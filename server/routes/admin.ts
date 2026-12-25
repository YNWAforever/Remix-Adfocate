import { Hono, type Context } from "hono";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminOperatorCrmRoutes } from "./adminOperatorCrm.js";
import { adminMissionRoutes } from "./adminMissions.js";
import { makeUserClient, serviceClient } from "../lib/supabase.js";
import { enrichAdminMissionRows } from "../lib/operatorCrm/repo.js";
import { fetchAllPages } from "../lib/queryPaging.js";
import { persistScores } from "../lib/persistScores.js";
import { shapeEngagedRoster, type EngagedSubmissionRow } from "../lib/engagedRoster.js";
import { markVerified } from "../lib/social/repo.js";
import { resolveStaff, type AdminEnv, type StaffUser } from "../lib/staffAuth.js";
import { staffMfaPending } from "../lib/staffMfa.js";
import { adminContentRoutes } from "./adminContent.js";
import { adminInsightsRoutes } from "./adminInsights.js";
import { adminRadarRoutes } from "./adminRadar.js";
import { adminBrandInviteRoutes } from "./adminBrandInvites.js";
import { adminCampaignRoutes } from "./adminCampaigns.js";
import { adminGiftRoutes } from "./adminGifts.js";
import { adminAcademyRoutes } from "./adminAcademy.js";
import { adminActiveMissionRoutes } from "./adminActiveMissions.js";
import { adminRewardHandoffRoutes } from "./adminRewardHandoffs.js";
import { requireStaffWorkspace, assertStaffResource, StaffWorkspaceError } from "../lib/staffWorkspace.js";
import { validateSubmissionEvidence } from "../../src/lib/submissionEvidence.js";
import { requireCapability, requirePlatformCapability, staffRouteRequirement, StaffCapabilityError } from "../lib/staffCapabilities.js";
import { adminStaffAccessRoutes } from "./adminStaffAccess.js";
import { adminMcpRoutes } from "./adminMcp.js";
import { adminAssistantRoutes } from "./adminAssistant.js";
import { staffMissionAssistRoutes } from "./assistant.js";
import { dbError } from "../lib/httpErrors.js";

/** Operator/brand admin endpoints. Every request requires an authenticated staff session
 *  resolved through staff_users; the retired shared-secret path is rejected. */
export const adminRoutes = new Hono<AdminEnv>();

adminRoutes.use("*", async (c, next) => {
  // Fail explicitly if a caller still sends the retired break-glass header. A matching
  // secret is never treated as authentication.
  const secret = process.env.ADMIN_SECRET;
  if (secret && c.req.header("x-admin-secret") === secret) {
    return c.json({ error: "A staff user session is required", code: "staff_session_required" }, 401);
  }
  // Primary: Supabase JWT → staff_users (or allowlist auto-promote).
  const auth = c.req.header("Authorization") ?? "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!jwt) return c.json({ error: "forbidden", code: "no_admin" }, 401);
  let authResult: Awaited<ReturnType<ReturnType<typeof makeUserClient>["auth"]["getUser"]>>;
  try { authResult = await makeUserClient(jwt).auth.getUser(); }
  catch { return c.json({ error: "Staff authentication service unavailable; retry", code: "staff_unavailable" }, 503); }
  const { data, error } = authResult;
  if (error && (!error.status || error.status >= 500)) return c.json({ error: "Staff authentication service unavailable; retry", code: "staff_unavailable" }, 503);
  if (error || !data.user) return c.json({ error: "invalid token", code: "bad_token" }, 401);
  let staff: StaffUser | null;
  try {
    // Pass email-verified so domain-wide (@fimmick.com) promotion only trusts a proven address.
    staff = await resolveStaff(
      serviceClient(),
      data.user.id,
      data.user.email ?? null,
      false, // Interactive access only reads existing grants; domain matches do not enrol staff.
    );
  } catch (err) {
    void err;
    return c.json({ error: "Staff service unavailable; retry", code: "staff_unavailable" }, 503);
  }
  if (!staff) return c.json({ error: "not staff", code: "not_staff" }, 403);
  const identity = { userId: staff.user_id, email: staff.email, active: true };
  c.set("staff", identity);
  const mfaPending = staffMfaPending(identity, jwt);
  c.set("staffMfaRequired", mfaPending);
  if (mfaPending && !/\/admin\/me\/?$/.test(new URL(c.req.url).pathname)) {
    return c.json({ error: "Staff MFA verification required", code: "mfa_required" }, 403);
  }
  await next();
});

// Scope legacy resources before service-role reads/writes, including opaque resource IDs.
// Capabilities add to the live staff/membership gates; brand owner/member is not a staff role.
adminRoutes.use("*", async (c, next) => {
  const parts = c.req.path.split("/").filter(Boolean);
  const relative = parts.slice(parts.indexOf("admin") + 1);
  try {
    const client = serviceClient();
    const requirement = staffRouteRequirement(c.req.method, relative.join("/"));
    if (requirement.kind === "identity") return next();
    if (requirement.kind === "deny") throw new StaffCapabilityError("STAFF_ROUTE_NOT_ALLOWED", 403);
    if (requirement.kind === "platform") {
      await requirePlatformCapability(client, c.get("staff"), "content.manage");
      return next();
    }
    const requested = c.req.query("workspace") || c.req.query("ws") || c.req.header("X-Workspace-Slug") || "";
    const scope = await requireStaffWorkspace(client, c.get("staff"), requested);
    // Reject conflicting aliases rather than silently choosing the first one.
    for (const value of [c.req.query("workspace"), c.req.query("ws"), c.req.header("X-Workspace-Slug")]) {
      if (value && value !== scope.workspaceId && value !== scope.workspaceSlug) throw new StaffWorkspaceError("NOT_FOUND", 404);
    }
    c.set("authorizedWorkspace", scope);
    if (requirement.kind === "workspace") c.set("workspaceAccess", await requireCapability(client, scope, requirement.anyOf));
    const tables: Record<string, string> = {
      creators: "creators", missions: "missions", submissions: "mission_submissions",
      applications: "mission_submissions", campaigns: "campaigns", gifts: "redemption_gifts", social: "creator_social_accounts",
    };
    const [kind, id] = relative;
    if (tables[kind] && id && id !== "review") await assertStaffResource(client, scope, tables[kind], id);
    if (!["GET", "HEAD"].includes(c.req.method)) {
      const body = await c.req.raw.clone().json().catch(() => null) as Record<string, unknown> | null;
      if (body?.workspace_id && body.workspace_id !== scope.workspaceId) throw new StaffWorkspaceError("NOT_FOUND", 404);
      for (const [field, table] of [["creator_id", "creators"], ["mission_id", "missions"]]) {
        if (typeof body?.[field] === "string") await assertStaffResource(client, scope, table, body[field] as string);
      }
      if (relative[2] === "missions" && relative[3]) await assertStaffResource(client, scope, "missions", relative[3]);
      if (relative[2] === "shortlist" && relative[3]) await assertStaffResource(client, scope, "creators", relative[3]);
    }
    // Existing list handlers consume these canonical filters. Resource checks above
    // remain mandatory for mutation/detail handlers that do not use a list filter.
    const url = new URL(c.req.url);
    url.searchParams.set("workspace", scope.workspaceId);
    url.searchParams.set("ws", scope.workspaceId);
    const headers = new Headers(c.req.raw.headers);
    headers.set("X-Workspace-Slug", scope.workspaceSlug);
    c.req.raw = new Request(url, { method: c.req.method, headers,
      ...(!["GET", "HEAD"].includes(c.req.method) ? { body: await c.req.raw.clone().arrayBuffer() } : {}),
    });
    await next();
  } catch (error) {
    if (error instanceof StaffCapabilityError) return c.json({
      error: error.status === 403 ? "This action requires an assigned staff capability. Ask the workspace or platform owner to review access."
        : error.code === "STAFF_CAPABILITY_SCHEMA_REQUIRED" ? "Staff access schema is not ready. Ask the release owner to review migrations; retry after repair."
        : "Staff access could not be checked. Please retry; your input is retained.", code: error.code,
    }, error.status);
    if (error instanceof StaffWorkspaceError) return c.json({ error: error.code === "WORKSPACE_MEMBERSHIP_REQUIRED"
      ? "Signed in as staff; ask the workspace owner to assign an active membership."
      : error.code === "NOT_FOUND" ? "Not found" : "Workspace service unavailable; retry", code: error.code }, error.status);
    throw error;
  }
});

adminRoutes.get("/me", (c) => {
  const s = c.get("staff");
  return c.json({ staff: { userId: s.userId, email: s.email }, mfa_required: c.get("staffMfaRequired") });
});

adminRoutes.route("/", adminOperatorCrmRoutes);
adminRoutes.route("/", adminStaffAccessRoutes);
adminRoutes.route("/", staffMissionAssistRoutes());
adminRoutes.route("/", adminMissionRoutes);
adminRoutes.route("/", adminContentRoutes);
adminRoutes.route("/", adminInsightsRoutes);
adminRoutes.route("/", adminRadarRoutes);
adminRoutes.route("/", adminBrandInviteRoutes);
adminRoutes.route("/", adminCampaignRoutes);
adminRoutes.route("/", adminGiftRoutes);
adminRoutes.route("/", adminAcademyRoutes);
adminRoutes.route("/active-missions", adminActiveMissionRoutes);
adminRoutes.route("/mcp", adminMcpRoutes);
adminRoutes.route("/assistant", adminAssistantRoutes);
adminRoutes.route("/", adminRewardHandoffRoutes);

// NOTE: interim — this lists submissions across ALL workspaces (filtered only by
// status). Fine while there is a single operator + one live workspace; the Brand
// Dashboard (Slice 8) replaces this with per-workspace, role-scoped review.
adminRoutes.get("/submissions", async (c) => {
  const status = c.req.query("status") ?? "submitted";
  const submissionId = c.req.query("submission_id");
  if (submissionId && !/^[0-9a-f-]{36}$/i.test(submissionId)) return c.json({ error: "Invalid submission", code: "bad_request" }, 400);
  const ws = c.req.query("workspace");
  const overdueOnly = c.req.query("overdue") === "1";
  const nowIso = new Date().toISOString();
  const svc = serviceClient();
  const query = () => {
    let q = svc
      .from("mission_submissions")
      .select(
        "id, mission_id, status, content_urls, evidence_revision, legacy_evidence_sql_valid, submitted_at, created_at, review_deadline, creator_id, creators!inner(display_name), missions!inner(slug, title, points_reward)",
      );
    if (submissionId) q = q.eq("id", submissionId);
    else if (overdueOnly) q = q.in("status", ["submitted", "under_review"]).lt("review_deadline", nowIso);
    else q = q.eq("status", status);
    if (ws) q = q.eq("missions.workspace_id", ws);
    return q.order("submitted_at", { ascending: true }).order("id");
  };
  // Paged: a single read is capped at max_rows (1000) and would silently truncate the queue.
  const { data, error } = await fetchAllPages((from, to) => query().range(from, to));
  if (error) return dbError(c, error, "db_error", 500);
  if (submissionId && !data?.length) return c.json({ error: "Not found", code: "not_found" }, 404);
  const overdueRows = await fetchAllPages((from, to) => {
    let q = svc
      .from("mission_submissions")
      .select("id, missions!inner(workspace_id)")
      .in("status", ["submitted", "under_review"])
      .lt("review_deadline", nowIso);
    if (ws) q = q.eq("missions.workspace_id", ws);
    return q.range(from, to);
  });
  if (overdueRows.error) return dbError(c, overdueRows.error, "db_error", 500);
  try {
    const nowMs = Date.now();
    const submissions = (await enrichAdminMissionRows(svc, data ?? [])).map((row) => {
      const pending = ["submitted", "under_review"].includes(String((row as { status?: unknown }).status ?? ""));
      const deadline = (row as { review_deadline?: string | null }).review_deadline;
      return { ...row, overdue: pending && Boolean(deadline && Date.parse(deadline) < nowMs) };
    });
    return c.json({ submissions, overdue_count: overdueRows.data.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to enrich submissions";
    return dbError(c, { message }, "db_error", 500);
  }
});

adminRoutes.post("/submissions/:id/approve", async (c) => {
  const parsed = await c.req.json<unknown>().catch(() => null);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as { notes?: unknown; quality_rating?: unknown }
    : {};
  if (body.notes !== undefined && body.notes !== null && typeof body.notes !== "string") {
    return c.json({ error: "notes must be a string", code: "bad_request" }, 400);
  }
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;
  const raw = body.quality_rating;
  if (raw !== undefined && raw !== null && (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 5)) {
    return c.json({ error: "quality_rating must be an integer 1-5", code: "bad_rating" }, 400);
  }
  const rating = typeof raw === "number" ? raw : null;
  const svc = serviceClient();
  const evidence = await svc.rpc("get_legacy_correction_evidence", { p_workspace: c.get("authorizedWorkspace").workspaceId, p_submission: c.req.param("id") });
  if (evidence.error) return c.json({ error: "Evidence lookup unavailable", code: "evidence_unavailable" }, 503);
  if (!evidence.data) return c.json({ error: "Not found", code: "not_found" }, 404);
  if (typeof evidence.data.sql_valid !== "boolean") return c.json({ error: "Evidence validation unavailable", code: "evidence_unavailable" }, 503);
  if (!evidence.data.sql_valid || !validateSubmissionEvidence(evidence.data.content_urls).ok) return c.json({
    error: "Stored work URLs are invalid. Request correction before approval.", code: "invalid_evidence",
  }, 400);
  // Audited wrapper: same engine, plus the acting operator in operator_audit_events.
  const scope = c.get("authorizedWorkspace");
  const { data, error } = await svc.rpc("decide_legacy_submission", {
    p_workspace: scope.workspaceId, p_operator: scope.userId, p_submission: c.req.param("id"),
    p_decision: "approve", p_notes: notes, p_quality_rating: rating,
  });
  if (error) return legacyDecisionError(c, error);
  await persistScores((data as { creator_id: string }).creator_id);
  return c.json(data);
});

adminRoutes.post("/submissions/:id/request-correction", async (c) => {
  const parsed = await c.req.json<unknown>().catch(() => null);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as { note?: unknown; request_id?: unknown; expected_revision?: unknown }
    : {};
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const requestId = typeof body.request_id === "string" ? body.request_id : "";
  const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : Number.NaN;
  if (!note || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return c.json({ error: "A reason, request UUID and revision are required", code: "bad_request" }, 400);
  const scope = c.get("authorizedWorkspace");
  const svc = serviceClient();
  try {
    // Existing receipts must reach the locked command for exact replay/payload
    // comparison even after replacement URLs and a newer revision were saved.
    const receipt = await svc.from("legacy_evidence_corrections").select("request_id")
      .eq("workspace_id", scope.workspaceId).eq("operator_id", scope.userId).eq("request_id", requestId).maybeSingle();
    if (receipt.error) return c.json({ error: "Correction request unavailable; retry the same request", code: "correction_unavailable" }, 503);
    if (!receipt.data) {
      const evidence = await svc.rpc("get_legacy_correction_evidence", { p_workspace: scope.workspaceId, p_submission: c.req.param("id") });
      if (evidence.error) return c.json({ error: "Evidence lookup unavailable; retry the same request", code: "correction_unavailable" }, 503);
      if (!evidence.data) return c.json({ error: "Not found", code: "not_found" }, 404);
      if (typeof evidence.data.sql_valid !== "boolean" || !Number.isSafeInteger(evidence.data.evidence_revision)) return c.json({ error: "Evidence validation unavailable; retry the same request", code: "correction_unavailable" }, 503);
      // A changed revision can mean the original request just committed after
      // the receipt read. The locked command checks its receipt before staleness.
      if (evidence.data.evidence_revision === expectedRevision && evidence.data.sql_valid && validateSubmissionEvidence(evidence.data.content_urls).ok) return c.json({ error: "Stored work URLs are valid; this correction is unavailable", code: "wrong_state" }, 409);
    }
  } catch {
    return c.json({ error: "Correction request unavailable; retry the same request", code: "correction_unavailable" }, 503);
  }
  const result = await svc.rpc("request_legacy_evidence_correction", { p_workspace: scope.workspaceId, p_operator: scope.userId,
    p_submission: c.req.param("id"), p_request: requestId, p_expected_revision: expectedRevision, p_note: note });
  if (result.error) {
    const code = result.error.message;
    if (["EVIDENCE_STALE", "IDEMPOTENCY_CONFLICT", "wrong_state"].includes(code)) return c.json({ error: "Record changed; reload and compare your retained input", code }, 409);
    if (code === "not_found" || code === "FORBIDDEN") return c.json({ error: "Not found", code: "not_found" }, 404);
    return c.json({ error: "Correction request unavailable; retry the same request", code: "correction_unavailable" }, 503);
  }
  return c.json(result.data);
});
// A concurrent decision by another operator surfaces as wrong_state: report it as a
// conflict so the loser refreshes instead of seeing a raw RPC message.
function legacyDecisionError(c: Context, error: { message: string }) {
  if (error.message === "wrong_state") return c.json({ error: "此提交已由其他營運人員處理，請重新整理。 / This submission was already decided. Refresh the queue.", code: "wrong_state" }, 409);
  if (error.message === "not_found") return c.json({ error: "Not found", code: "not_found" }, 404);
  if (error.message === "FORBIDDEN") return c.json({ error: "This action requires an assigned staff capability.", code: "FORBIDDEN" }, 403);
  if (error.message === "rejection_reason_required" || error.message === "rejection_reason_too_long") return c.json({ error: "請填寫 1-500 字的拒絕原因 / A rejection reason of 1-500 characters is required", code: error.message }, 400);
  if (error.message === "insufficient_budget") return c.json({ error: "工作空間預算不足，請先增值。 / The workspace budget cannot cover this reward. Top up the budget first.", code: "insufficient_budget" }, 409);
  if (error.message === "bad_rating") return c.json({ error: "quality_rating must be an integer 1-5", code: "bad_rating" }, 400);
  return dbError(c, error, "rpc_error", 500);
}

adminRoutes.post("/submissions/:id/reject", async (c) => {
  const body = await c.req.json<{ notes?: unknown }>().catch(() => ({}) as { notes?: unknown });
  const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
  // The creator only learns why their work was not accepted from this note.
  if (!notes) return c.json({ error: "請填寫拒絕原因 / A rejection reason is required", code: "rejection_reason_required" }, 400);
  if ([...notes].length > 500) return c.json({ error: "原因上限為 500 字 / Limit: 500 characters", code: "rejection_reason_too_long" }, 400);
  const svc = serviceClient();
  const scope = c.get("authorizedWorkspace");
  const { data, error } = await svc.rpc("decide_legacy_submission", {
    p_workspace: scope.workspaceId, p_operator: scope.userId, p_submission: c.req.param("id"),
    p_decision: "reject", p_notes: notes, p_quality_rating: null,
  });
  if (error) return legacyDecisionError(c, error);
  await persistScores((data as { creator_id: string }).creator_id);
  return c.json(data);
});

// Pending applications (status='applied') across workspaces — interim single-operator
// scope, same caveat as /submissions above (Brand Dashboard replaces with role-scoped review).
adminRoutes.get("/applications", async (c) => {
  const ws = c.req.query("workspace");
  const svc = serviceClient();
  const query = () => {
    let q = svc
      .from("mission_submissions")
      .select("id, mission_id, created_at, creator_id, creators!inner(display_name), missions!inner(slug, title, points_reward)")
      .eq("status", "applied");
    if (ws) q = q.eq("missions.workspace_id", ws);
    return q.order("created_at", { ascending: true }).order("id");
  };
  const { data, error } = await fetchAllPages((from, to) => query().range(from, to));
  if (error) return dbError(c, error, "db_error", 500);
  try {
    return c.json({ applications: await enrichAdminMissionRows(svc, data ?? []) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to enrich applications";
    return dbError(c, { message }, "db_error", 500);
  }
});

// Engaged users: creators with >=1 active participation (joined/submitted/under_review),
// each expandable to their active missions. Approved rows are pulled only for the
// completed/points rollups. Interim single-operator/single-workspace scope (same
// caveat as /submissions and /applications above; the Brand Dashboard replaces this).
adminRoutes.get("/engaged", async (c) => {
  const ws = c.req.query("workspace");
  const svc = serviceClient();
  const query = () => {
    let q = svc
      .from("mission_submissions")
      .select(
        "id, mission_id, creator_id, status, points_awarded, created_at, submitted_at, reviewed_at, review_deadline, creators!inner(id, display_name, avatar_url, level, xp), missions!inner(slug, title)",
      )
      .in("status", ["joined", "submitted", "under_review", "approved"]);
    if (ws) q = q.eq("missions.workspace_id", ws);
    return q.order("created_at", { ascending: true }).order("id");
  };
  const { data, error } = await fetchAllPages((from, to) => query().range(from, to));
  if (error) return dbError(c, error, "db_error", 500);
  return c.json({ creators: shapeEngagedRoster((data ?? []) as unknown as EngagedSubmissionRow[]) });
});

export async function acceptApplicationWithWorkflow(svc: SupabaseClient, submissionId: string) {
  const accepted = await svc.rpc("accept_application", { p_submission: submissionId });
  if (accepted.error) return { data: null, error: accepted.error, stage: "accept" as const };

  const submission = accepted.data;
  const missionResult = await svc
    .from("missions")
    .select("creator_workflow_mode")
    .eq("id", submission.mission_id)
    .maybeSingle();
  if (missionResult.error) return { data: null, error: missionResult.error, stage: "mission" as const };
  if (!missionResult.data) return { data: null, error: null, stage: "not_found" as const };

  if (missionResult.data.creator_workflow_mode === "active_workspace") {
    const workflow = await svc.rpc("create_mission_workflow", {
      p_submission: submission.id,
    });
    if (workflow.error) return { data: null, error: workflow.error, stage: "workflow" as const };
    return {
      data: { submission, workflow: workflow.data },
      error: null,
      stage: null,
    };
  }

  return { data: submission, error: null, stage: null };
}

for (const action of ["accept", "decline"] as const) {
  adminRoutes.post(`/applications/:id/${action}`, async (c) => {
    let body: { notes?: unknown; request_id?: unknown; expected_revision?: unknown } | null = null;
    try { const text = await c.req.text(); body = text.trim() ? JSON.parse(text) : {}; } catch { /* Reject malformed non-empty JSON below. */ }
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "Invalid application command", code: "invalid_command" }, 400);
    const notes = typeof body.notes === "string" ? body.notes.trim() : null;
    if (action === "decline" && !notes) return c.json({ error: "請填寫拒絕原因 / A decline reason is required", code: "application_reason_required" }, 400);
    if (typeof body.notes === "string" && [...body.notes].length > 500) return c.json({ error: "原因上限為 500 字 / Limit: 500 characters", code: "application_reason_too_long" }, 400);
    const revision = body.expected_revision ?? 0;
    if (!Number.isSafeInteger(revision) || Number(revision) < 0) return c.json({ error: "Invalid application revision", code: "invalid_command" }, 400);
    const scope = c.get("authorizedWorkspace"), operator = c.get("staff").userId!;
    // Older callers send {}. Their logical decision still has one stable receipt;
    // an explicitly supplied request key is never replaced on a transport retry.
    const hex = createHash("sha256").update(JSON.stringify(["application/v1", scope.workspaceId, operator, c.req.param("id"), action])).digest("hex");
    const fallback = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    const request = body.request_id ?? fallback;
    if (typeof request !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request)) return c.json({ error: "Invalid application request", code: "invalid_command" }, 400);
    const { data, error } = await Promise.resolve(serviceClient().rpc("decide_mission_application", {
      p_workspace: scope.workspaceId, p_operator: operator, p_submission: c.req.param("id"),
      p_request: request, p_expected_revision: Number(revision), p_decision: action, p_notes: action === "decline" ? notes : null,
    })).catch(() => ({ data: null, error: { message: "unavailable" } }));
    if (error) {
      if (error.message === "FORBIDDEN") return c.json({ error: "Application review access is required", code: "FORBIDDEN" }, 403);
      if (error.message === "application_not_found") return c.json({ error: "Application not found", code: "not_found" }, 404);
      if (error.message === "closed") return c.json({ error: "任務已截止 / This mission is no longer accepting applications", code: "closed" }, 409);
      if (["APPLICATION_STALE", "IDEMPOTENCY_CONFLICT"].includes(error.message)) return c.json({ error: "申請已更新；保留輸入並重新讀取 / Refresh the application; input is retained", code: error.message }, 409);
      if (["mission_full", "application_reason_required", "application_reason_too_long", "invalid_command"].includes(error.message)) return c.json({ error: error.message, code: error.message }, 400);
      return c.json({ error: "申請服務未能完成；保留輸入並重試同一要求 / Application unavailable; retry the same request", code: "application_unavailable" }, 503);
    }
    if (!data?.decision && !data?.conflict) return c.json({ error: "尚未確認保存；請重試同一要求 / Saving is not confirmed; retry the same request", code: "application_unavailable" }, 503);
    if (data?.conflict) {
      const winner = data.decision;
      const time = winner?.decidedAt && Number.isFinite(Date.parse(winner.decidedAt))
        ? new Intl.DateTimeFormat("zh-HK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Hong_Kong" }).format(new Date(winner.decidedAt)) : "未提供 / Unknown";
      return c.json({ error: `申請已處理：${winner?.actorLabel || "處理者未提供 / Unknown operator"} · ${time}。請重新讀取；輸入已保留。 / Already processed; refresh to continue.`, code: "APPLICATION_DECIDED", current_decision: winner }, 409);
    }
    return c.json(data);
  });
}

adminRoutes.post("/social/:accountId/verify", async (c) => {
  try {
    const account = await markVerified(serviceClient(), c.req.param("accountId"));
    return c.json({ account });
  } catch (error) {
    const ecode = typeof error === "object" && error && "code" in error ? (error.code as string) : null;
    if (ecode === "handle_taken") return c.json({ error: "Handle already verified by another creator", code: ecode }, 409);
    return c.json({ error: "Manual verify failed", code: "db_error" }, 500);
  }
});

adminRoutes.post("/gifts/:id/codes", async (c) => {
  const parsed = await c.req.json<unknown>().catch(() => null);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as { codes?: unknown }
    : {};
  if (!Array.isArray(body.codes) || body.codes.some((code) => typeof code !== "string")) {
    return c.json({ error: "codes must be an array of strings", code: "bad_request" }, 400);
  }
  const codes = body.codes.map((code) => (code as string).trim()).filter(Boolean);
  if (codes.length === 0) return c.json({ error: "no codes", code: "empty_codes" }, 400);
  const giftId = c.req.param("id");
  const svc = serviceClient();

  const { data: g, error: gErr } = await svc
    .from("redemption_gifts")
    .select("id, workspace_id")
    .eq("id", giftId)
    .maybeSingle();
  if (gErr) return dbError(c, gErr, "db_error", 500);
  if (!g) return c.json({ error: "not_found", code: "not_found" }, 404);

  const rows = codes.map((code) => ({ gift_id: giftId, workspace_id: g.workspace_id, code }));
  const { error: insErr } = await svc.from("redemption_codes").insert(rows);
  if (insErr) {
    // 23505 = unique_violation: a code already exists in this gift's pool.
    if (insErr.code === "23505") return c.json({ error: "duplicate codes", code: "duplicate_codes" }, 409);
    return dbError(c, insErr, "db_error", 500);
  }

  // Set stock to the codes left to give out, counted after the insert, rather than adding to a
  // value read earlier: a concurrent add or redemption would otherwise be overwritten.
  const { count, error: countErr } = await svc
    .from("redemption_codes")
    .select("id", { count: "exact", head: true })
    .eq("gift_id", giftId)
    .eq("status", "available");
  if (countErr) return dbError(c, countErr, "db_error", 500);
  const { error: updErr } = await svc
    .from("redemption_gifts")
    .update({ stock_remaining: count ?? 0 })
    .eq("id", giftId);
  if (updErr) return dbError(c, updErr, "db_error", 500);
  return c.json({ added: codes.length });
});
