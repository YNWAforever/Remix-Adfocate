import { Hono } from "hono";
import { submissionInputError, validateSubmissionEvidence } from "../../src/lib/submissionEvidence.js";
import { ALL_CATEGORY, missionCategoryValues } from "../../src/lib/missionCategories.js";
import { MISSION_LIST_SELECT, serializeMission } from "../lib/missionDecision.js";
import type { Context } from "hono";
import type { Env } from "../app.js";
import { makeUserClient } from "../lib/supabase.js";
import type { PostgrestError } from "@supabase/supabase-js";
import { dbError } from "../lib/httpErrors.js";
import { englishCopy, localizeRow, requestLang, withEnglish } from "../lib/localizedNames.js";

export const missionRoutes = new Hono<Env>();
export const MY_MISSIONS_SELECT =
  "id, status, content_urls, review_notes:reviewer_notes, points_awarded, submitted_at, reviewed_at, created_at, resubmit_count, mission_workflows(id), missions!inner(slug, title, category, points_reward, mission_type, revision_limit, creator_workflow_mode)";
export const LEGACY_MY_MISSIONS_SELECT =
  "id, status, content_urls, review_notes:reviewer_notes, points_awarded, submitted_at, reviewed_at, created_at, resubmit_count, missions!inner(slug, title, category, points_reward, mission_type, revision_limit)";
// Deploy-order guard: these projections keep creator history readable until the
// resubmission migration is applied.
export const MY_MISSIONS_NO_RESUBMIT_SELECT =
  "id, status, content_urls, review_notes:reviewer_notes, points_awarded, submitted_at, reviewed_at, created_at, mission_workflows(id), missions!inner(slug, title, category, points_reward, mission_type, creator_workflow_mode)";
export const LEGACY_MY_MISSIONS_NO_RESUBMIT_SELECT =
  "id, status, content_urls, review_notes:reviewer_notes, points_awarded, submitted_at, reviewed_at, created_at, missions!inner(slug, title, category, points_reward, mission_type)";

function isMissingResubmitColumn(error: Pick<PostgrestError, "code" | "message"> | null) {
  return Boolean(
    error
      && (error.code === "42703" || error.code === "PGRST204")
      && error.message.includes("resubmit_count"),
  );
}

function isMissingWorkflowMode(error: Pick<PostgrestError, "code" | "message"> | null) {
  return Boolean(
    error
      && (error.code === "42703" || error.code === "PGRST204")
      && error.message.includes("creator_workflow_mode"),
  );
}

export async function findMissionForMode(
  supabase: ReturnType<typeof makeUserClient>,
  workspaceId: string,
  slug: string,
  activeOnly = false,
) {
  let currentQuery = supabase
    .from("missions")
    .select("id, creator_workflow_mode")
    .eq("workspace_id", workspaceId)
    .eq("slug", slug);
  if (activeOnly) currentQuery = currentQuery.eq("status", "active");
  const current = await currentQuery.maybeSingle();
  if (!current.error || !isMissingWorkflowMode(current.error)) return current;

  let legacyQuery = supabase
    .from("missions")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("slug", slug);
  if (activeOnly) legacyQuery = legacyQuery.eq("status", "active");
  const legacy = await legacyQuery.maybeSingle();
  return {
    data: legacy.data ? { id: legacy.data.id, creator_workflow_mode: "legacy" as const } : null,
    error: legacy.error,
  };
}

export async function listMyMissions(
  supabase: ReturnType<typeof makeUserClient>,
  creatorId: string,
  status?: string,
) {
  const run = (columns: string) => {
    let query = supabase.from("mission_submissions").select(columns).eq("creator_id", creatorId);
    if (status) query = query.eq("status", status);
    return query.order("created_at", { ascending: false });
  };

  const current = await run(MY_MISSIONS_SELECT);
  if (!current.error) return { ...current, resubmitAvailable: true };
  if (isMissingResubmitColumn(current.error)) {
    const withoutResubmit = await run(MY_MISSIONS_NO_RESUBMIT_SELECT);
    if (!withoutResubmit.error || !isMissingWorkflowMode(withoutResubmit.error)) {
      return { ...withoutResubmit, resubmitAvailable: false };
    }
    return { ...(await run(LEGACY_MY_MISSIONS_NO_RESUBMIT_SELECT)), resubmitAvailable: false };
  }
  if (!isMissingWorkflowMode(current.error)) return { ...current, resubmitAvailable: true };

  const legacy = await run(LEGACY_MY_MISSIONS_SELECT);
  if (!legacy.error) return { ...legacy, resubmitAvailable: true };
  if (!isMissingResubmitColumn(legacy.error)) return { ...legacy, resubmitAvailable: true };
  return { ...(await run(LEGACY_MY_MISSIONS_NO_RESUBMIT_SELECT)), resubmitAvailable: false };
}

// RPC raise-messages double as stable codes. Map them to HTTP; anything else is a 500.
const RPC_409 = new Set([
  "mission_full", "already_joined", "not_open", "closed",
  "level_locked", "wrong_state", "empty_urls", "not_authenticated",
  "not_application", "already_applied", "verification_required",
  "revision_limit_reached", "deadline_passed", "IDEMPOTENCY_CONFLICT",
]);
const RPC_400 = new Set(["invalid_request", "invalid_evidence"]);
function isMissingRpc(error: { code?: string; message?: string } | null) {
  return Boolean(error && (error.code === "PGRST202" || /could not find the function/i.test(error.message ?? "")));
}
function rpcError(c: Context<Env>, error: Pick<PostgrestError, "message">) {
  const msg = error.message ?? "";
  if (msg === "invalid_evidence") return c.json({ error: "Use complete HTTP(S) work URLs without credentials", code: "invalid_evidence" }, 400);
  if (RPC_400.has(msg)) return c.json({ error: msg, code: msg }, 400);
  if (msg === "not_found") return c.json({ error: msg, code: msg }, 404);
  if (RPC_409.has(msg)) return c.json({ error: msg, code: msg }, 409);
  return dbError(c, { message: msg }, "db_error", 500);
}

missionRoutes.get("/", async (c) => {
  const category = c.req.query("category");
  const supabase = makeUserClient(c.get("jwt"));
  let q = supabase
    .from("missions")
    .select(MISSION_LIST_SELECT)
    .eq("workspace_id", c.get("workspaceId"))
    .eq("status", "active")            // B1: never surface draft/closed to creators
    .order("created_at", { ascending: false });
  if (category && category !== ALL_CATEGORY) q = q.in("category", missionCategoryValues(category));
  const { data, error } = await q;
  if (error) return dbError(c, error, "db_error", 500);

  // Annotate each mission with the caller's submission status (or null).
  const { data: subs, error: statusError } = await supabase
    .from("mission_submissions")
    .select("mission_id, status")
    .eq("creator_id", c.get("userId"))
    .eq("workspace_id", c.get("workspaceId"));
  if (statusError) return dbError(c, statusError, "db_error", 500);
  const byId = new Map((subs ?? []).map((s) => [s.mission_id, s.status]));
  const english = requestLang(c) === "en" ? await englishCopy(supabase, "missions", "id", (data ?? []).map((m) => m.id)) : new Map();
  const missions = (data ?? []).map((m) => ({ ...serializeMission(withEnglish(m, "missions", english.get(m.id))), my_status: byId.get(m.id) ?? null }));
  return c.json({ missions });
});

/** Caller's own submissions (joined to their missions). Registered before /:slug. */
missionRoutes.get("/my", async (c) => {
  const status = c.req.query("status");
  const supabase = makeUserClient(c.get("jwt"));
  const { data, error, resubmitAvailable } = await listMyMissions(
    supabase,
    c.get("userId"),
    status,
  );
  if (error) return dbError(c, error, "db_error", 500);
  const rows = (data ?? []) as unknown as Array<Record<string, unknown> & {
    status: string;
    resubmit_count?: number | null;
    mission_workflows?: { id: string } | Array<{ id: string }> | null;
    missions?: { slug?: string; creator_workflow_mode?: "legacy" | "active_workspace"; revision_limit?: number | null };
  }>;
  const english = requestLang(c) === "en" ? await englishCopy(supabase, "missions", "slug", rows.map((row) => row.missions?.slug), c.get("workspaceId")) : new Map();
  const submissions = rows.map((row) => {
    const workflows = row.mission_workflows;
    const workflow = Array.isArray(workflows) ? workflows[0] : workflows;
    const { mission_workflows: _missionWorkflows, ...submission } = row;
    void _missionWorkflows;
    const resubmitCount = Number((submission as { resubmit_count?: number | null }).resubmit_count ?? 0);
    const revisionLimit = Number(row.missions?.revision_limit ?? 0);
    const resubmitRemaining = Math.max(0, revisionLimit - resubmitCount);
    return {
      ...submission,
      ...(row.missions ? { missions: withEnglish(row.missions, "missions", english.get(String(row.missions.slug))) } : {}),
      resubmit_count: resubmitCount,
      revision_limit: revisionLimit,
      resubmit_remaining: resubmitRemaining,
      resubmit_available: resubmitAvailable,
      closed: submission.status === "rejected" && (resubmitRemaining === 0 || !resubmitAvailable),
      creator_workflow_mode: row.missions?.creator_workflow_mode ?? "legacy",
      active_workflow_id: workflow?.id ?? null,
    };
  });
  return c.json({ submissions });


});

missionRoutes.get("/:slug", async (c) => {
  const supabase = makeUserClient(c.get("jwt"));
  const { data, error } = await supabase
    .from("missions")
    .select("*, workspaces(name)")
    .eq("workspace_id", c.get("workspaceId"))
    .eq("slug", c.req.param("slug"))
    .eq("status", "active")            // B1: draft/closed → 404 for creators
    .maybeSingle();
  if (error) return dbError(c, error, "db_error", 500);
  if (!data) return c.json({ error: "Not found", code: "not_found" }, 404);
  // Flatten the joined brand name to a top-level `brand`; drop the nested object.
  return c.json(serializeMission(localizeRow(data, "missions", requestLang(c))));
});

/** Join an open mission. */
missionRoutes.post("/:slug/join", async (c) => {
  const supabase = makeUserClient(c.get("jwt"));
  const { data: m, error: mErr } = await findMissionForMode(
    supabase,
    c.get("workspaceId"),
    c.req.param("slug"),
    true,
  );
  if (mErr) return dbError(c, mErr, "db_error", 500);
  if (!m) return c.json({ error: "not_found", code: "not_found" }, 404);

  const result = await joinMissionWithWorkflowRecovery(
    supabase,
    m,
    c.get("userId"),
    c.get("workspaceId"),
  );
  if (result.error) return rpcError(c, result.error);
  return c.json(result.data);
});

/** Submit content for a joined mission. */
missionRoutes.put("/:slug/submit", async (c) => {
  const raw = await c.req.json<unknown>().catch(() => null);
  const body = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as { content_urls: string[]; submission_data?: Record<string, unknown>; request_id?: string }
    : { content_urls: [] };
  const supabase = makeUserClient(c.get("jwt"));
  const { data: m, error: mErr } = await findMissionForMode(
    supabase,
    c.get("workspaceId"),
    c.req.param("slug"),
  );
  if (mErr) return dbError(c, mErr, "db_error", 500);
  if (!m) return c.json({ error: "not_found", code: "not_found" }, 404);

  const result = await submitMissionForMode(supabase, m, body);
  if (result.mismatch) return c.json({ code: "WORKFLOW_MODE_MISMATCH" }, 409);
  if (result.error) {
    if (isMissingRpc(result.error)) return c.json({ error: "schema_not_ready", code: "schema_not_ready" }, 503);
    return rpcError(c, result.error);
  }
  return c.json(result.data);
});

/** Apply to an application-gated mission (one-tap). Operator vets via /admin/applications. */
missionRoutes.post("/:slug/apply", async (c) => {
  const supabase = makeUserClient(c.get("jwt"));
  const { data: m, error: mErr } = await supabase
    .from("missions")
    .select("id")
    .eq("workspace_id", c.get("workspaceId"))
    .eq("slug", c.req.param("slug"))
    .maybeSingle();
  if (mErr) return dbError(c, mErr, "db_error", 500);
  if (!m) return c.json({ error: "not_found", code: "not_found" }, 404);

  const { data, error } = await supabase.rpc("apply_mission", { p_mission: m.id });
  if (error) return rpcError(c, error);
  return c.json(data);
});
type MissionMode = {
  id: string;
  creator_workflow_mode: string;
};

type SubmissionBody = {
  content_urls: string[];
  submission_data?: Record<string, unknown>;
  request_id?: string;
};

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function joinMissionWithWorkflowRecovery(
  supabase: ReturnType<typeof makeUserClient>,
  mission: MissionMode,
  creatorId: string,
  workspaceId: string,
) {
  if (mission.creator_workflow_mode !== "active_workspace") {
    const joined = await supabase.rpc("join_mission", { p_mission: mission.id });
    return { data: joined.data, error: joined.error };
  }

  const joined = await supabase.rpc("join_active_mission", {
    p_mission: mission.id,
  });
  if (!joined.error) {
    return { data: joined.data, error: null };
  }

  if (joined.error.message !== "already_joined") {
    return { data: null, error: joined.error };
  }

  // Historical joined submissions deliberately recover only the workflow. Their
  // joined reward values are unknown and require the audited operator backfill.
  let submission;
  {
    const existing = await supabase
      .from("mission_submissions")
      .select("*")
      .eq("mission_id", mission.id)
      .eq("creator_id", creatorId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (existing.error) return { data: null, error: existing.error };
    if (!existing.data || existing.data.status !== "joined") {
      return { data: null, error: joined.error };
    }
    submission = existing.data;
  }

  const workflow = await supabase.rpc("create_mission_workflow", {
    p_submission: submission.id,
  });
  if (workflow.error) return { data: null, error: workflow.error };
  return {
    data: { submission, workflow: workflow.data },
    error: null,
  };
}

export async function submitMissionForMode(
  supabase: ReturnType<typeof makeUserClient>,
  mission: MissionMode,
  body: SubmissionBody,
) {
  if (mission.creator_workflow_mode === "active_workspace") {
    return { mismatch: true, data: null, error: null };
  }
  const inputError = submissionInputError(body.content_urls, body.submission_data);
  if (inputError) return { mismatch: false, data: null,
    error: Object.assign(new Error(inputError === "invalid_submission_data" ? "invalid_request" : "invalid_evidence"), {
      code: "22023", details: "", hint: "",
    }) };
  const evidence = validateSubmissionEvidence(body.content_urls);
  if (!evidence.ok) return { mismatch: false, data: null,
    error: Object.assign(new Error("invalid_evidence"), { code: "22023", details: "", hint: "" }) };

  // First submissions keep the original RPC. A rejected submission answers
  // wrong_state there, so recover through resubmit_mission without a pre-read.
  const submitted = await supabase.rpc("submit_mission", {
    p_mission: mission.id,
    p_urls: evidence.urls,
    p_data: body.submission_data ?? {},
  });
  if (!submitted.error || submitted.error.message !== "wrong_state") {
    return { mismatch: false, data: submitted.data, error: submitted.error };
  }

  const requestId = body.request_id && REQUEST_ID.test(body.request_id) ? body.request_id : crypto.randomUUID();
  const resubmitted = await supabase.rpc("resubmit_mission", {
    p_mission: mission.id,
    p_urls: evidence.urls,
    p_data: body.submission_data ?? {},
    p_request: requestId,
  });
  return { mismatch: false, data: resubmitted.data, error: resubmitted.error, requestId };
}
