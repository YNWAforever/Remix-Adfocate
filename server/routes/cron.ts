import { createHash, timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import type { Env } from "../app.js";
import { refreshDueSocialAccounts } from "../lib/social/service.js";
import { serviceClient } from "../lib/supabase.js";

export const cronRoutes = new Hono<Env>();

/** Vercel cron bearer check; digests make the comparison constant-time for any input length. */
function cronAuthorized(c: Context<Env>): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(c.req.header("Authorization") ?? ""), digest(`Bearer ${expected}`));
}

function hasLiveScanConfig() {
  return Boolean(
    process.env.RAPIDAPI_KEY &&
      process.env.RAPIDAPI_INSTAGRAM_PROFILE_URL &&
      process.env.RAPIDAPI_THREADS_PROFILE_URL,
  );
}

cronRoutes.get("/social-refresh", async (c) => {
  if (!cronAuthorized(c)) {
    return c.json({ error: "Unauthorized", code: "unauthorized" }, 401);
  }

  if (!hasLiveScanConfig()) {
    return c.json({ scanned: 0, failed: 0, skipped: true, code: "provider_not_configured" });
  }

  const result = await refreshDueSocialAccounts(25);
  return c.json(result);
});

cronRoutes.get("/mcp-audit-retention", async (c) => {
  if (!cronAuthorized(c))
    return c.json({ error: "Unauthorized", code: "unauthorized" }, 401);
  if (process.env.STUDIO_MCP_ENABLED !== "true") return c.json({ deleted: 0, skipped: true, code: "mcp_disabled" });
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const svc = serviceClient();
  const { error, count } = await svc.from("mcp_call_audit").delete({ count: "exact" }).lt("created_at", cutoff);
  if (error) return c.json({ deleted: 0, error: "retention_failed" }, 503);
  const proposals = await svc.from("assistant_proposal_audit").delete({ count: "exact" }).lt("created_at", cutoff);
  if (proposals.error) return c.json({ deleted: count ?? 0, proposalsDeleted: 0, error: "proposal_retention_failed" }, 503);
  const progressCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const progress = await svc.from("assistant_progress").delete({ count: "exact" }).lt("created_at", progressCutoff);
  if (progress.error) return c.json({ deleted: count ?? 0, proposalsDeleted: proposals.count ?? 0, progressDeleted: 0, error: "progress_retention_failed" }, 503);
  return c.json({ deleted: count ?? 0, proposalsDeleted: proposals.count ?? 0, progressDeleted: progress.count ?? 0, cutoff, progressCutoff });
});

cronRoutes.get("/daily", async (c) => {
  if (!cronAuthorized(c))
    return c.json({ error: "Unauthorized", code: "unauthorized" }, 401);
  const svc = serviceClient();
  const out: { published: number | null; snapshotted: number | null; campaignsClosed: number | null; deadlineReminders: number | null; errors: string[] } =
    { published: null, snapshotted: null, campaignsClosed: null, deadlineReminders: null, errors: [] };

  try { const { data, error } = await svc.rpc("content_publish_scheduled"); if (error) throw error; out.published = data ?? 0; }
  catch (e: unknown) { out.errors.push("publish:" + (e instanceof Error ? e.message : String(e))); }

  try { const { data, error } = await svc.rpc("snapshot_campaign_leaderboards"); if (error) throw error; out.snapshotted = data ?? 0; }
  catch (e: unknown) { out.errors.push("snapshot:" + (e instanceof Error ? e.message : String(e))); }

  try { const { data, error } = await svc.rpc("close_due_campaigns"); if (error) throw error; out.campaignsClosed = data ?? 0; }
  catch (e: unknown) { out.errors.push("close:" + (e instanceof Error ? e.message : String(e))); }

  // Active-mission work items due within 24h (approaching) or past due (overdue); the
  // emitter dedupes per item, so a daily run notifies each creator at most once per state.
  try { const { data, error } = await svc.rpc("emit_active_mission_deadline_notifications"); if (error) throw error; out.deadlineReminders = data ?? 0; }
  catch (e: unknown) { out.errors.push("deadlines:" + (e instanceof Error ? e.message : String(e))); }

  if (out.errors.length) console.error(JSON.stringify({ level: "error", code: "cron_daily_failed", errors: out.errors }));

  return c.json(out);
});
