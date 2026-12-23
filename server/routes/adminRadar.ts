// server/routes/adminRadar.ts
import { Hono } from "hono";
import { serviceClient } from "../lib/supabase.js";
import { shapeRadar } from "../lib/radar.js";
import type { AdminEnv } from "../lib/staffAuth.js";
import { dbError } from "../lib/httpErrors.js";
import { chunk, fetchAllPages } from "../lib/queryPaging.js";

const DAY_MS = 86_400_000;
const VALID_DAYS = [30] as const; // only 30d in Slice 2; extend later

export const adminRadarRoutes = new Hono<AdminEnv>();

// GET /admin/radar?workspace=<uuid?>&days=<30>
// Inherits the staff-auth middleware from adminRoutes — no extra guard.
adminRadarRoutes.get("/radar", async (c) => {
  const rawDays = c.req.query("days");
  const days = rawDays ? Number(rawDays) : 30;
  if (!(VALID_DAYS as readonly number[]).includes(days)) {
    return c.json({ error: "days must be 30", code: "validation" }, 422);
  }
  const ws = c.req.query("workspace") || "";

  const now = new Date().toISOString();
  const nowMs = Date.parse(now);
  const cutoffIso = new Date(nowMs - days * DAY_MS).toISOString();
  // At-risk lookback: creators idle for > 30d must have had activity in the past 180d to appear.
  // This fence prevents a full table scan as submission volume grows.
  const atRiskFenceIso = new Date(nowMs - 180 * DAY_MS).toISOString();
  // Due-soon threshold: deadlines within the next 2 calendar days
  const dueSoonIso = new Date(nowMs + 2 * DAY_MS).toISOString();

  const svc = serviceClient();

  // Every queue is read in full: a response stops at 1000 rows, which would skew totals.
  // Submissions, scoped to the workspace when one is given.
  const submissions = <Q extends string>(columns: Q) => {
    const query = svc.from("mission_submissions").select(columns);
    return ws ? query.eq("workspace_id", ws) : query;
  };

  const [allSubs, overdue, rising, newCreators] = await Promise.all([
    // Queue A: all historical submissions with creator info (used to derive at-risk creators).
    fetchAllPages((from, to) => submissions("creator_id, status, created_at, submitted_at, reviewed_at, creators!inner(display_name, phone)")
      .gte("created_at", atRiskFenceIso)
      .order("id").range(from, to)),
    // Queue B: submissions whose review_deadline is overdue OR due within 2 days.
    fetchAllPages((from, to) => submissions("id, creator_id, status, review_deadline, creators!inner(display_name), missions!inner(title)")
      .in("status", ["submitted", "under_review"])
      .not("review_deadline", "is", null)
      .lte("review_deadline", dueSoonIso)
      .order("review_deadline", { ascending: true }).order("id").range(from, to)),
    // Queue C: approved submissions in last `days` days (quality signal for rising performers).
    fetchAllPages((from, to) => submissions("creator_id, quality_rating, creators!inner(display_name, level)")
      .eq("status", "approved")
      .gte("reviewed_at", cutoffIso)
      .order("id").range(from, to)),
    // Queue D: creators registered in last `days` days.
    // Creator ownership uses the same authorized workspace as every other queue.
    fetchAllPages((from, to) => svc
      .from("creators")
      .select("id, display_name, phone, created_at")
      .eq("workspace_id", ws)
      .gte("created_at", cutoffIso)
      .order("created_at", { ascending: false }).order("id").range(from, to)),
  ]);

  // Queue D anti-join (done in shapeRadar): which of those new creators have taken part in anything.
  const participants = await Promise.all(chunk(newCreators.data.map((creator) => creator.id as string)).map((batch) =>
    fetchAllPages((from, to) => submissions("creator_id").in("creator_id", batch).order("id").range(from, to))));

  const failed = [allSubs, overdue, rising, newCreators, ...participants].find((result) => result.error);
  if (failed?.error) return dbError(c, failed.error, "db_error", 500);

  const radar = shapeRadar({
    now,
    days,
    allSubmissions: allSubs.data as unknown as Parameters<typeof shapeRadar>[0]["allSubmissions"],
    overdueSubmissions: overdue.data as unknown as Parameters<typeof shapeRadar>[0]["overdueSubmissions"],
    recentApprovals: rising.data as unknown as Parameters<typeof shapeRadar>[0]["recentApprovals"],
    newCreators: newCreators.data as Parameters<typeof shapeRadar>[0]["newCreators"],
    allParticipantIds: participants.flatMap((batch) => batch.data.map((r) => (r as unknown as { creator_id: string }).creator_id)),
  });

  return c.json({ radar });
});
