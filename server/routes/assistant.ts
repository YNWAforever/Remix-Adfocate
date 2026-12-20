import { createHash, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { draftEdit } from "../lib/assistant/draftEdit.js";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { Env } from "../app.js";
import { makeUserClient, serviceClient } from "../lib/supabase.js";
import { runAssistant, liveProvider, type AssistantProvider } from "../lib/assistant/chat.js";
import { UUID, validateAssistantRequest, withProviderDeadline } from "../lib/assistant/requestPolicy.js";
import type { ChatMessage } from "../lib/llm.js";
import { AssistError, parseAssistContext, type AssistPrincipal } from "../lib/assistant/contextPolicy.js";
import type { AdminEnv } from "../lib/staffAuth.js";
import { requireCapability } from "../lib/staffCapabilities.js";
import { authorizeIntegrationSources } from "../lib/integrations/evidence.js";
import { readRequestToolDetails, saveToolTrace } from "../lib/studio/toolTraces.js";
import { createMcpRuntime } from "../lib/mcp/client.js";
import { loadMcpRegistry, parseMcpToolName } from "../lib/mcp/policy.js";
import { loadWorkspaceMcpServers, recordMcpCall, runFencedMcpTool } from "../lib/mcp/registry.js";
import { PROPOSAL_TOOL_DEFS } from "../lib/assistant/tools.js";
import { proposalRequestId, signProposalToken } from "../lib/assistant/proposalToken.js";
import { PROVIDER_TIMEOUT_MS } from "../lib/assistant/requestPolicy.js";
import { loadAssistantProgress, recordAssistantProgress } from "../lib/assistant/progress.js";
import { planContentHash, planMessageHash, planSigningConfigured, signPlanToken, verifyPlanToken, type PlanTokenPayload } from "../lib/assistant/planToken.js";
import { buildApprovedPlanConstraint, buildPlanMessages, buildPlanSkillRegistry, buildPlanResults, parsePlanContinuation, parsePlannerResponse, parseSelectedStepIds, parseSubmittedPlan } from "../lib/assistant/skillPlanner.js";
import { buildPlanContinuation, planInstruction, type PlanContinuation, type PlanStepResult, type SkillPlanLocale, type StudioPlan } from "../../src/lib/studio/skillPlan.js";
import { buildStudioPlanningContext } from "../lib/studio/planningContext.js";
import {
  buildStoredPlanReceipt,
  buildStoredPlanRecovery,
  buildPlanStepsFromStoredRecovery,
  parseStoredPlanReceipt,
  parseStoredPlanResultFields,
  summarizePlan,
  toStudioPlanReceipt,
  type StoredPlanReceiptContents,
  type StoredPlanReceiptFields,
  type StoredPlanSummary,
} from "../lib/studio/planReceipt.js";
import type { SkillPlannerPreviewRuntime } from "../lib/assistant/skillPlannerPreview.js";
import { campaignProjectionForTurn, type CampaignPilotRuntime } from "../lib/studio/campaignPilot.js";

/** D20 is offline only. No request flag, env variable or configured gateway key enables this provider. */
async function missionAssist(body: unknown, principal: AssistPrincipal, getClient: typeof serviceClient, provider?: AssistantProvider) {
  let requestId: string | undefined;
  try {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AssistError("bad_request", 400);
    const value = body as Record<string, unknown>;
    let input: ReturnType<typeof validateAssistantRequest>;
    try { input = validateAssistantRequest(value); } catch { throw new AssistError("bad_request", 400); }
    requestId = input.requestId;
    if (input.conversationId) throw new AssistError("bad_request", 400);
    const context = parseAssistContext(value.assist_context);
    if (!provider) return { status: 503 as const, body: { code: "assist_disabled", error: "Mission AI is disabled pending provider evaluation. The source checklist remains available.", request_id: requestId, persistence: "not_saved", generation: "not_started" } };
    const result = await withProviderDeadline(signal => runAssistant(getClient(), {
      query: input.message, locale: input.locale, workspace: principal.workspaceId, history: [], assistContext: context,
    }, { provider, principal, signal }));
    return { status: 200 as const, body: { ...result, request_id: requestId, persistence: "not_saved", generation: "completed", provider: "mock" } };
  } catch (error) {
    const known = error instanceof AssistError ? error : new AssistError("provider_outcome_unknown", 503);
    return { status: known.status, body: { code: known.code, error: known.code === "not_found" ? "Context not found for this role. Your input is retained."
      : known.code === "bad_request" ? "Check the context IDs and message. Your input is retained."
        : "Assistance unavailable or outcome unknown. Your input is retained. Do not retry automatically.",
      request_id: requestId, persistence: "not_saved", generation: known.code === "provider_outcome_unknown" ? "unknown" : "not_started" } };
  }
}

function envMcpServers() {
  const registry = loadMcpRegistry();
  if (registry.errors.length) console.info(`[mcp] config: ${registry.errors.slice(0, 3).join("; ").slice(0, 300)}`);
  return registry.servers;
}

/**
 * D0 MCP skills are dark by default and only reachable from studio threads.
 * With STUDIO_MCP_REGISTRY=true the workspace registry is authoritative and only servers the
 * creator has consented to are exposed; when the optional tables are absent we fall back to the
 * env allowlist so phase 1 keeps working.
 */
async function studioMcpRuntime(input: {
  store: ReturnType<typeof serviceClient>;
  creatorId: string;
  workspaceId: string;
  requestId: string;
  signal?: AbortSignal;
}) {
  if (process.env.STUDIO_MCP_ENABLED !== "true") return null;
  let servers = envMcpServers();
  let serverIds: ReadonlyMap<string, string> = new Map();
  if (process.env.STUDIO_MCP_REGISTRY === "true") {
    const registry = await loadWorkspaceMcpServers(input.store, input.workspaceId, input.creatorId);
    if (registry.available) {
      servers = [...registry.servers];
      serverIds = registry.serverIds;
    } else {
      console.info("[mcp] workspace registry unavailable; using the env allowlist");
    }
  }
  if (!servers.length) return null;
  const runtime = createMcpRuntime(servers);
  const defs = await runtime.prepare(input.signal);
  if (!defs.length) return null;
  return {
    defs,
    run: async (name: string, args: string, abort?: AbortSignal) => {
      const started = Date.now();
      const parsed = parseMcpToolName(name);
      const fenced = await runFencedMcpTool(input.store, {
        serverId: parsed ? serverIds.get(parsed.server) : undefined,
        creatorId: input.creatorId,
        workspaceId: input.workspaceId,
      }, () => runtime.run(name, args, abort));
      if (parsed) {
        void recordMcpCall(input.store, {
          requestId: input.requestId,
          serverName: parsed.server,
          toolName: parsed.tool,
          creatorId: input.creatorId,
          workspaceId: input.workspaceId,
          outcome: fenced.outcome,
          durationMs: Date.now() - started,
        });
      }
      return fenced.result;
    },
  };
}

/** Decorates proposals with a signed execution token when the execution flag/key are present. */
export function proposalEnvelope(
  result: { proposals?: Array<{ kind: "brief"; sections: string[] }> },
  input: { threadId: string | null; requestId: string },
  creatorId: string,
  workspaceId: string,
) {
  if (!result.proposals?.length) return {};
  const execution = process.env.STUDIO_ASSISTANT_PROPOSAL_EXECUTION === "true";
  const proposals = result.proposals.map((proposal, index) => {
    const token = execution
      ? signProposalToken({
        kind: "brief",
        threadId: input.threadId,
        creatorId,
        workspaceId,
        requestId: proposalRequestId(input.requestId, index),
        content: proposal.sections,
      })
      : null;
    return token ? { ...proposal, token } : proposal;
  });
  return { proposals };
}

/** Workspace skills the current creator has not consented/connected yet (prompt hint only, best-effort). */
async function loadUnconnectedSkills(store: ReturnType<typeof serviceClient>, workspaceId: string, creatorId: string): Promise<string[]> {
  try {
    const servers = await store.from("mcp_servers").select("id,name,auth_mode").eq("workspace_id", workspaceId).eq("enabled", true).eq("read_only", true);
    if (servers.error) return [];
    const rows = (servers.data ?? []) as Array<{ id: string; name: string; auth_mode?: string | null }>;
    if (!rows.length) return [];
    const ids = rows.map(row => row.id);
    const [consents, connections] = await Promise.all([
      store.from("mcp_consents").select("server_id").in("server_id", ids).eq("creator_id", creatorId).eq("workspace_id", workspaceId).is("revoked_at", null),
      store.from("mcp_oauth_connections").select("server_id").in("server_id", ids).eq("creator_id", creatorId).eq("workspace_id", workspaceId).is("revoked_at", null),
    ]);
    if (consents.error || connections.error) return [];
    const consented = new Set(((consents.data ?? []) as Array<{ server_id: string }>).map(row => row.server_id));
    const connected = new Set(((connections.data ?? []) as Array<{ server_id: string }>).map(row => row.server_id));
    return rows.filter(row => !consented.has(row.id) || (row.auth_mode === "oauth" && !connected.has(row.id))).map(row => row.name).slice(0, 5);
  } catch {
    return [];
  }
}

const PLAN_UNAVAILABLE_MESSAGE = "This plan is unavailable or out of date. Plan again. Your input is retained.";
const PLAN_CONTEXT_CHANGED_MESSAGE = "The conversation context changed. Plan again. Your input is retained.";
const PLAN_REQUEST_MISMATCH_MESSAGE = "This plan can only run once with the confirmed steps and instruction. Plan again. Your input is retained.";
const PLAN_DISABLED_MESSAGE = "Skill planning is disabled. Your input is retained.";
const PLAN_RECOVERY_UNAVAILABLE_MESSAGE = "This saved plan can no longer be reviewed. Start a new request if you still want to continue.";
const PLAN_CONFIRMATION_ACTION = "skill_plan_confirmation";

type PlanProposalRequest = {
  message: string;
  requestId: string;
  conversationId: string;
  locale: SkillPlanLocale;
  contextVersion: string;
  continuation?: PlanContinuation;
};

type PlanConfirmation = {
  plan: StudioPlan;
  payload: PlanTokenPayload;
  selectedStepIds: string[];
  instruction: string;
};

type PlanConfirmationIdentity = {
  p_workspace: string;
  p_creator: string;
  p_request: string;
};

type PlanReceipt = Partial<StoredPlanReceiptContents> & { plan?: StoredPlanSummary };

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function planReceiptFields(receipt: PlanReceipt) {
  return {
    ...(receipt.planResults ? { plan_results: receipt.planResults } : {}),
    ...(receipt.toolsUsed?.length ? { tools_used: receipt.toolsUsed } : {}),
    ...(receipt.limitations?.length ? { limitations: receipt.limitations } : {}),
    ...(receipt.plan && receipt.planResults
      ? { plan_receipt: toStudioPlanReceipt({ plan: receipt.plan, planResults: receipt.planResults }) } : {}),
  };
}

function planConfirmationFingerprint(confirmation: PlanConfirmation, conversationId: string, locale: string): string {
  return createHash("sha256").update(JSON.stringify({
    version: 1,
    executionRequestId: confirmation.payload.executionRequestId,
    creatorId: confirmation.payload.creatorId,
    workspaceId: confirmation.payload.workspaceId,
    threadId: confirmation.payload.threadId,
    conversationId,
    contextVersion: confirmation.payload.contextVersion,
    messageHash: confirmation.payload.messageHash,
    planHash: confirmation.payload.planHash,
    locale,
    selectedStepIds: confirmation.selectedStepIds,
    instruction: confirmation.instruction,
  }), "utf8").digest("hex");
}

/**
 * The shared assistant reservation hashes only the original message and context.
 * Bind the creator's confirmed selections and instruction to the signed execution
 * ID in the existing Studio receipt ledger before any provider work starts.
 */
async function bindPlanConfirmation(
  store: ReturnType<typeof serviceClient>,
  identity: PlanConfirmationIdentity,
  fingerprint: string,
): Promise<"bound" | "conflict" | "unavailable"> {
  const inserted = await store.from("studio_commands").insert({
    workspace_id: identity.p_workspace,
    creator_id: identity.p_creator,
    request_id: identity.p_request,
    action: PLAN_CONFIRMATION_ACTION,
    payload: { version: 1, fingerprint },
    result: { confirmed: true },
  });
  if (!inserted.error) return "bound";
  const duplicate = inserted.error.code === "23505" || /duplicate key/i.test(inserted.error.message ?? "");
  if (!duplicate) return "unavailable";
  const existing = await store.from("studio_commands")
    .select("action,payload")
    .eq("workspace_id", identity.p_workspace)
    .eq("creator_id", identity.p_creator)
    .eq("request_id", identity.p_request)
    .maybeSingle();
  if (existing.error || !existing.data) return "unavailable";
  const payload = existing.data.payload;
  const bound = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown> : null;
  return existing.data.action === PLAN_CONFIRMATION_ACTION && bound?.version === 1 && bound.fingerprint === fingerprint
    ? "bound" : "conflict";
}

async function storePlanReceipt(
  store: ReturnType<typeof serviceClient>,
  identity: PlanConfirmationIdentity,
  receipt: StoredPlanReceiptFields,
): Promise<void> {
  try {
    const updated = await store.from("studio_commands").update({ result: { confirmed: true, ...receipt } })
      .eq("workspace_id", identity.p_workspace)
      .eq("creator_id", identity.p_creator)
      .eq("request_id", identity.p_request)
      .eq("action", PLAN_CONFIRMATION_ACTION);
    if (updated.error) console.warn(`[skill-plan] receipt store unavailable (${updated.error.code ?? "error"})`);
  } catch {
    console.warn("[skill-plan] receipt store unavailable (exception)");
  }
}

async function loadPlanReceipt(
  store: ReturnType<typeof serviceClient>,
  identity: PlanConfirmationIdentity,
  fingerprint: string,
): Promise<PlanReceipt> {
  try {
    const stored = await store.from("studio_commands")
      .select("action,payload,result")
      .eq("workspace_id", identity.p_workspace)
      .eq("creator_id", identity.p_creator)
      .eq("request_id", identity.p_request)
      .maybeSingle();
    if (stored.error || !stored.data || stored.data.action !== PLAN_CONFIRMATION_ACTION) return {};
    const payload = objectRecord(stored.data.payload);
    if (payload?.version !== 1 || payload.fingerprint !== fingerprint) return {};
    const result = objectRecord(stored.data.result);
    const full = parseStoredPlanReceipt(result);
    if (full) return full;
    return parseStoredPlanResultFields(result) ?? {};
  } catch {
    return {};
  }
}

function parsePlanProposalBody(value: unknown): PlanProposalRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  let input: ReturnType<typeof validateAssistantRequest>;
  try { input = validateAssistantRequest(raw); } catch { return null; }
  if (!input.conversationId) return null;
  const contextVersion = typeof raw.context_version === "string" ? raw.context_version.trim() : "";
  if (!contextVersion || contextVersion.length > 80) return null;
  let continuation: PlanContinuation | null;
  try { continuation = parsePlanContinuation(raw.continuation); }
  catch { return null; }
  return {
    message: input.message,
    requestId: input.requestId,
    conversationId: input.conversationId,
    locale: input.locale as SkillPlanLocale,
    contextVersion,
    ...(continuation ? { continuation } : {}),
  };
}

function parsePlanRecoveryBody(value: unknown): { reference: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  return typeof raw.recovery_ref === "string" && UUID.test(raw.recovery_ref)
    ? { reference: raw.recovery_ref } : null;
}

/** Continuation can only retain the lookup work it was given; completed creative work may refresh beside it. */
function continuationAllowsPlanSteps(
  continuation: PlanContinuation,
  steps: ReadonlyArray<{ kind: "lookup" | "creative" }>,
  requireLookup = false,
): boolean {
  const hasLookup = steps.some(step => step.kind === "lookup");
  if (requireLookup && !hasLookup) return false;
  if (!steps.some(step => step.kind === "creative")) return true;
  if (continuation.remaining.some(step => step.kind === "creative")) return true;
  return continuation.completedCreative && hasLookup;
}

type PlanProposalOutcome =
  | { status: "plan"; plan: StudioPlan }
  | { status: "none" }
  | { status: "invalid" }
  | { status: "unavailable" };

type LoadedStudioContext = NonNullable<Awaited<ReturnType<typeof import("../lib/studio/assistantContext.js").loadStudioContext>>>;

/** Mounted behind the existing staff identity, single membership and submission.review gates. */
export function staffMissionAssistRoutes(testProvider?: AssistantProvider) {
  const r = new Hono<AdminEnv>();
  r.post("/assistant/mission-assist", async c => {
    const scope = c.get("authorizedWorkspace");
    const access = await requireCapability(serviceClient(), scope, "submission.review");
    const result = await missionAssist(await c.req.json().catch(() => null), { workspaceId: scope.workspaceId, userId: scope.userId, role: access.role }, serviceClient, testProvider);
    return c.json(result.body, result.status);
  });
  return r;
}

export type AssistantRouteClients = {
  makeUserClient?: typeof makeUserClient;
  serviceClient?: typeof serviceClient;
  mcpRuntime?: typeof studioMcpRuntime;
  skillPlannerPreview?: SkillPlannerPreviewRuntime;
  campaignPilot?: CampaignPilotRuntime | null;
};

type PlanAccess =
  | { mode: "mock" | "preview"; planner: AssistantProvider; executor: AssistantProvider }
  | { mode: "disabled" };

/** Provider remains injectable. The shared DB request record is claimed before any provider call.
 * Skill planning is callable with both explicit offline mock providers, or for an actor admitted
 * by a host-injected preview runtime on a Vercel preview deployment. Entrypoints never compose it. */
export function assistantRoutes(testProvider?: AssistantProvider, testPlanProvider?: AssistantProvider, clients?: AssistantRouteClients) {
  const mockPlanEnabled = Boolean(testProvider && testPlanProvider && testProvider !== liveProvider && testPlanProvider !== liveProvider);
  const preview = clients?.skillPlannerPreview;
  const planAccessFor = (workspaceId: string, creatorId: string): PlanAccess => {
    if (mockPlanEnabled && testProvider && testPlanProvider) {
      return { mode: "mock", planner: testPlanProvider, executor: testProvider };
    }
    if (preview?.allows(workspaceId, creatorId)) {
      return { mode: "preview", planner: preview.planner, executor: preview.executor };
    }
    return { mode: "disabled" };
  };
  const userFor = clients?.makeUserClient ?? makeUserClient;
  const storeFor = clients?.serviceClient ?? serviceClient;
  const mcpFor = clients?.mcpRuntime ?? studioMcpRuntime;
  const r = new Hono<Env>();
  r.post("/draft-edit", c => draftEdit(c,testProvider));
  r.post("/mission-assist", async c => {
    const result = await missionAssist(await c.req.json().catch(() => null), { workspaceId: c.get("workspaceId"), userId: c.get("userId"), role: "creator" }, () => userFor(c.get("jwt")), testProvider);
    return c.json(result.body, result.status);
  });
  type ChatOutcome = { status: number; body: unknown };
  type ChatEmit = (event: { type: "delta"; text: string } | { type: "progress"; step: string }) => void | Promise<void>;

  async function handleAssistantChat(c: Context<Env>, emit?: ChatEmit): Promise<ChatOutcome> {
    const done = (body: unknown, status = 200): ChatOutcome => ({ status, body });
    // A disconnected SSE client must not abort generation or persistence.
    const sendEvent: ChatEmit | undefined = emit ? async (event) => { try { await emit(event); } catch { /* client gone */ } } : undefined;
    const rawBody = await c.req.json().catch(() => null);
    let input: ReturnType<typeof validateAssistantRequest>;
    try { input = validateAssistantRequest(rawBody); }
    catch { return done({ error: "Use a request UUID and a message of at most 4000 Unicode characters", code: "bad_request" }, 400); }
    const client = userFor(c.get("jwt"));
    const store = storeFor();
    const workspaceId = c.get("workspaceId");
    const planAccess = planAccessFor(workspaceId, c.get("userId"));
    const planMode = Boolean(rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      && ("plan" in rawBody || "selected_step_ids" in rawBody));
    let planConfirmation: PlanConfirmation | undefined;
    if (planMode) {
      if (planAccess.mode === "disabled") return done({ code: "plan_disabled", error: PLAN_DISABLED_MESSAGE }, 404);
      if (!planSigningConfigured()) return done({ code: "PLAN_UNAVAILABLE", error: PLAN_UNAVAILABLE_MESSAGE }, 403);
      if (!input.conversationId) return done({ code: "bad_request", error: "A Studio conversation is required for a confirmed plan." }, 400);
      const body = rawBody as Record<string, unknown>;
      const plan = parseSubmittedPlan(body.plan);
      if (!plan) return done({ code: "PLAN_UNAVAILABLE", error: PLAN_UNAVAILABLE_MESSAGE }, 403);
      const payload = verifyPlanToken(plan.token);
      if (!payload) return done({ code: "PLAN_UNAVAILABLE", error: PLAN_UNAVAILABLE_MESSAGE }, 403);
      const userId = c.get("userId");
      if (payload.creatorId !== userId || payload.workspaceId !== workspaceId || payload.conversationId !== input.conversationId
        || payload.locale !== input.locale || payload.messageHash !== planMessageHash(input.message)
        || payload.planHash !== planContentHash(plan) || payload.contextVersion !== plan.contextVersion
        || payload.executionRequestId !== plan.executionRequestId
        || Date.parse(plan.expiresAt) !== payload.exp) {
        return done({ code: "PLAN_UNAVAILABLE", error: PLAN_UNAVAILABLE_MESSAGE }, 403);
      }
      if (input.requestId !== payload.executionRequestId) {
        return done({ code: "PLAN_REQUEST_MISMATCH", error: PLAN_REQUEST_MISMATCH_MESSAGE }, 409);
      }
      const selection = parseSelectedStepIds(plan, body.selected_step_ids);
      if ("code" in selection) {
        return done({
          code: selection.code,
          error: selection.code === "PLAN_SELECTION_EMPTY" ? "Select at least one plan step." : "The selected plan steps are invalid.",
        }, 400);
      }
      const rawInstruction = body.instruction;
      if (rawInstruction !== undefined && typeof rawInstruction !== "string") {
        return done({ code: "bad_request", error: "Plan instruction must be text." }, 400);
      }
      planConfirmation = {
        plan,
        payload,
        selectedStepIds: selection.selectedStepIds,
        instruction: rawInstruction === undefined ? "" : planInstruction(rawInstruction),
      };
    }
    // Preview execution is scoped to an already approved plan. Ordinary direct chat keeps its
    // existing provider path; the host must inject preview providers explicitly.
    const assistantProvider = planConfirmation && planAccess.mode !== "disabled" ? planAccess.executor : testProvider;
    let studio: Awaited<ReturnType<typeof import("../lib/studio/assistantContext.js").loadStudioContext>>;
    if (input.conversationId) {
      try {
        if (process.env.STUDIO_THREADS === "true") {
          studio = await (await import("../lib/studio/assistantContext.js")).loadStudioContext(store,client,c.get("userId"),workspaceId,input.conversationId);
        } else {
          // Disabling Studio must not reclassify its retained private history as general chat.
          // Classify before reading history, reserving a request or calling any model.
          const thread = await store.from("studio_threads").select("id").eq("conversation_id",input.conversationId)
            .eq("creator_id",c.get("userId")).eq("workspace_id",workspaceId).maybeSingle();
          if (thread.error) throw new Error("studio_unavailable");
          if (thread.data) return done({ code:"studio_disabled", error:"Studio assistance is disabled. Your input is retained.",
            request_id:input.requestId, persistence:"not_saved", generation:"not_started" },503);
        }
      }
      catch { return done({code:"studio_unavailable",error:"Studio context or history unavailable"},503); }
    }
    if (planConfirmation) {
      if (!studio) return done({ code: "PLAN_UNAVAILABLE", error: PLAN_UNAVAILABLE_MESSAGE }, 403);
      if (studio.threadId !== planConfirmation.payload.threadId || studio.contextVersion !== planConfirmation.payload.contextVersion) {
        return done({ code: "PLAN_CONTEXT_CHANGED", error: PLAN_CONTEXT_CHANGED_MESSAGE }, 409);
      }
    }
    const identity = { p_workspace: workspaceId, p_creator: c.get("userId"), p_request: input.requestId };
    let planFingerprint: string | undefined;
    if (planConfirmation) {
      planFingerprint = planConfirmationFingerprint(planConfirmation, input.conversationId!, input.locale);
      const binding = await bindPlanConfirmation(store, identity, planFingerprint);
      if (binding === "conflict") return done({ code: "PLAN_REQUEST_MISMATCH", error: PLAN_REQUEST_MISMATCH_MESSAGE }, 409);
      if (binding === "unavailable") {
        return done({ error: "Assistant request storage unavailable", code: "request_store_unavailable", request_id: input.requestId, persistence: "unknown" }, 503);
      }
    }
    const reportProgress = (step: string) => {
      void recordAssistantProgress(store, { requestId: input.requestId, creatorId: c.get("userId"), workspaceId, step });
      if (sendEvent) void sendEvent({ type: "progress", step });
    };
    const reserved = await store.rpc("reserve_assistant_request", { ...identity, p_message: input.message,
      p_locale: input.locale, p_conversation: input.conversationId ?? null, p_context_version: studio?.contextVersion ?? "r1" });
    if (reserved.error) {
      const code = reserved.error.message;
      if (planConfirmation && code === "IDEMPOTENCY_CONFLICT") {
        return done({ code: "PLAN_REQUEST_MISMATCH", error: PLAN_REQUEST_MISMATCH_MESSAGE }, 409);
      }
      if(studio && !planConfirmation && code === "IDEMPOTENCY_CONFLICT") {
        const recovered=await store.rpc("resolve_studio_request_context",{...identity,p_message:input.message,p_locale:input.locale,p_conversation:input.conversationId,p_context_version:studio.contextVersion});
        if(!recovered.error && recovered.data) return done(recovered.data);
      }
      if (["RATE_LIMITED", "REQUEST_INFLIGHT"].includes(code)) return done({ error: "Please wait before retrying this request", code }, 429);
      if (code === "IDEMPOTENCY_CONFLICT") return done({ error: "Request payload changed; compare the existing request", code }, 409);
      if (code === "not_found" || code === "FORBIDDEN") return done({ error: "Conversation not found", code: "not_found" }, 404);
      return done({ error: "Assistant request storage unavailable", code: "request_store_unavailable", request_id: input.requestId, persistence: "unknown" }, 503);
    }
    if (reserved.data?.action === "replay") {
      if (!planConfirmation) return done(reserved.data.result);
      const savedResult = objectRecord(reserved.data.result);
      const receipt = await loadPlanReceipt(store, identity, planFingerprint!);
      if (!savedResult || !receipt.planResults) return done(reserved.data.result);
      const replayToolDetails = receipt.toolsUsed?.length
        ? await readRequestToolDetails(store, input.requestId, receipt.toolsUsed) : [];
      return done({
        ...savedResult,
        ...planReceiptFields(receipt),
        ...(replayToolDetails.length ? { tool_details: replayToolDetails } : {}),
      });
    }
    if (planConfirmation && reserved.data?.action === "wait") {
      return done({ code: "PLAN_REQUEST_MISMATCH", error: PLAN_REQUEST_MISMATCH_MESSAGE }, 409);
    }
    if (reserved.data?.action !== "reserved") return done({ request_id: input.requestId, persistence: "unknown", code: "request_pending" }, 202);

    let history: ChatMessage[] = studio?.history ?? [];
    if (input.conversationId && !studio) {
      const prior = await client.from("assistant_messages").select("role, content")
        .eq("conversation_id", input.conversationId).order("created_at", { ascending: false })
        .order("turn_order", { ascending: false }).limit(20);
      if (prior.error) return done({ error: "Conversation history unavailable; your input is retained", code: "history_unavailable", request_id: input.requestId, persistence: "failed" }, 503);
      history = (prior.data ?? []).filter((m) => m.role === "user" || m.role === "assistant").reverse()
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    }
    const claimed = await store.rpc("claim_assistant_request", identity);
    if (claimed.error) {
      if (planConfirmation) return done({ error: "Assistant request storage unavailable", code: "request_store_unavailable", request_id: input.requestId, persistence: "unknown" }, 503);
      return done({ request_id: input.requestId, persistence: "unknown", code: "request_pending" }, 202);
    }
    if (claimed.data !== true) {
      if (planConfirmation) return done({ code: "PLAN_REQUEST_MISMATCH", error: PLAN_REQUEST_MISMATCH_MESSAGE }, 409);
      return done({ request_id: input.requestId, persistence: "unknown", code: "request_pending" }, 202);
    }
    const markUnknown = async () => { try { await store.rpc("mark_assistant_request_unknown", identity); } catch { /* Outcome remains unknown; never regenerate automatically. */ } };
    let result;
    let planResults: PlanStepResult[] | undefined;
    try {
      if(studio?.integrationSources?.length) await authorizeIntegrationSources({creatorId:c.get("userId"),workspaceId},studio.integrationSources,"model",{requestId:input.requestId});
      const unconnectedSkills = studio ? await loadUnconnectedSkills(store, workspaceId, c.get("userId")) : [];
      result = await withProviderDeadline(async (signal) => {
        if (studio) reportProgress("skills");
        const mcp = studio ? await mcpFor({ store, creatorId: c.get("userId"), workspaceId, requestId: input.requestId, signal }) : null;
        const proposalDefs = studio && !planConfirmation && process.env.STUDIO_ASSISTANT_PROPOSALS === "true" ? PROPOSAL_TOOL_DEFS : [];
        const planRegistry = planConfirmation ? buildPlanSkillRegistry(mcp?.defs ?? []) : null;
        const approvedPlan = planConfirmation && planRegistry
          ? buildApprovedPlanConstraint(planConfirmation.plan, planConfirmation.selectedStepIds, planRegistry.skillIds, planConfirmation.instruction)
          : undefined;
        const assistantResult = await runAssistant(client,
          {
            query: input.message,
            locale: input.locale,
            workspace: workspaceId,
            creatorId: c.get("userId"),
            history,
            studioContext: studio?.context,
            studioBrandId: studio?.brandId,
            historyChanged: studio?.contextChanged,
            unconnectedSkills: planConfirmation ? [] : unconnectedSkills,
            ...(studio ? { campaignProjection: await campaignProjectionForTurn(clients?.campaignPilot, { workspaceId, creatorId: c.get("userId") }, studio.brandId) ?? undefined } : {}),
          },
          {
            ...(assistantProvider ? { provider: assistantProvider } : {}),
            ...(planConfirmation && input.conversationId ? { providerSessionId: input.conversationId } : {}),
            ...(approvedPlan ? { approvedPlan } : {}),
            signal,
            onProgress: reportProgress,
            ...(sendEvent ? { onDelta: (text: string) => sendEvent({ type: "delta", text }) } : {}),
            softStopAt: Date.now() + PROVIDER_TIMEOUT_MS - 15000,
            ...(mcp || proposalDefs.length ? { studioToolDefs: [...(mcp?.defs ?? []), ...proposalDefs], ...(mcp ? { runStudioTool: (name: string, args: string, abort?: AbortSignal) => mcp.run(name, args, abort) } : {}) } : {}),
          });
        if (planConfirmation && planRegistry) {
          planResults = buildPlanResults(planConfirmation.plan, planConfirmation.selectedStepIds, planRegistry.skillIds, assistantResult);
        }
        return assistantResult;
      });
    } catch (error) {
      // Only the error's own message, never the conversation, so the failure can be traced.
      console.warn(`[assistant] generation failed (request ${input.requestId}): ${String(error instanceof Error ? error.message : error).slice(0, 300)}`);
      await markUnknown();
      return done({ error: "Generation outcome is unknown. Check this request before starting another", code: "provider_outcome_unknown", request_id: input.requestId, persistence: "unknown" }, 503);
    }
    const toolDetails = result.toolsUsed?.length ? await readRequestToolDetails(store, input.requestId, result.toolsUsed) : [];
    try {
      if(studio && (studio.integrationSources?.length || planConfirmation)) {
        if (studio.integrationSources?.length) await authorizeIntegrationSources({creatorId:c.get("userId"),workspaceId},studio.integrationSources,"read");
        const current = await (await import("../lib/studio/assistantContext.js")).loadStudioContext(store,client,c.get("userId"),workspaceId,input.conversationId!);
        if(current?.contextVersion !== studio.contextVersion) {
          await markUnknown();
          return done(planConfirmation
            ? { code:"PLAN_CONTEXT_CHANGED", persistence:"failed", generation:"completed_discarded", request_id:input.requestId, error:"Conversation context changed. Plan again. Your input is retained." }
            : { code:"studio_context_changed", persistence:"failed", generation:"completed_discarded", request_id:input.requestId, error:"來源已變更，已停止保存回覆。輸入仍保留。" }, 409);
        }
      }
      const planReceipt = planConfirmation && planResults
        ? toStudioPlanReceipt({ plan: summarizePlan(planConfirmation.plan), planResults }) : undefined;
      const recovery = planConfirmation && planResults && studio
        ? buildStoredPlanRecovery({
          plan: planConfirmation.plan,
          planResults,
          creatorId: c.get("userId"),
          workspaceId,
          threadId: studio.threadId,
          conversationId: input.conversationId!,
          originalRequestId: input.requestId,
          contextVersion: studio.contextVersion,
          instruction: planConfirmation.instruction,
          reference: randomUUID(),
        })
        : undefined;
      const storedPlanReceipt = planConfirmation && planResults
        ? buildStoredPlanReceipt({ plan: planConfirmation.plan, planResults, toolsUsed: result.toolsUsed, limitations: result.limitations, recovery })
        : undefined;
      if (storedPlanReceipt && planFingerprint) await storePlanReceipt(store, identity, storedPlanReceipt);
      const saved = await store.rpc("save_assistant_turn", { ...identity, p_answer: result.answer, p_citations: result.citations });
      if (!saved.error && saved.data?.persistence === "saved") {
        await saveToolTrace(store, saved.data.conversation_id ?? input.conversationId, result.answer, result.toolsUsed, input.requestId);
        return done({ ...saved.data, ...(result.toolsUsed?.length ? { tools_used: result.toolsUsed } : {}), ...(toolDetails.length ? { tool_details: toolDetails } : {}), ...(result.limitations?.length ? { limitations: result.limitations } : {}), ...(planResults ? { plan_results: planResults } : {}), ...(planReceipt ? { plan_receipt: planReceipt } : {}), ...proposalEnvelope(result, { threadId: studio?.threadId ?? null, requestId: input.requestId }, c.get("userId"), workspaceId) });
      }
      await markUnknown();
      if(studio?.integrationSources?.length) return done({code:"studio_context_changed",persistence:"failed",request_id:input.requestId,error:"來源或儲存權限已變更，已停止返回衍生回覆。"},409);
      return done({ ...result, conversation_id: input.conversationId ?? null, request_id: input.requestId,
        ...(result.toolsUsed?.length ? { tools_used: result.toolsUsed } : {}),
        ...(toolDetails.length ? { tool_details: toolDetails } : {}),
        ...(planResults ? { plan_results: planResults } : {}),
        ...(planReceipt ? { plan_receipt: planReceipt } : {}),
        ...proposalEnvelope(result, { threadId: studio?.threadId ?? null, requestId: input.requestId }, c.get("userId"), workspaceId),
        persistence: saved.error?.code && /^(22|23|P0)/.test(saved.error.code) ? "failed" : "unknown" });
    } catch {
      await markUnknown();
      if(studio?.integrationSources?.length) return done({code:"studio_context_changed",persistence:"failed",request_id:input.requestId,error:"來源權限尚未確認；沒有保存或返回衍生回覆。"},409);
      return done({ ...result, conversation_id: input.conversationId ?? null, request_id: input.requestId, ...(result.toolsUsed?.length ? { tools_used: result.toolsUsed } : {}), ...(toolDetails.length ? { tool_details: toolDetails } : {}), ...(planResults ? { plan_results: planResults } : {}), ...(planConfirmation && planResults ? { plan_receipt: toStudioPlanReceipt({ plan: summarizePlan(planConfirmation.plan), planResults }) } : {}), ...proposalEnvelope(result, { threadId: studio?.threadId ?? null, requestId: input.requestId }, c.get("userId"), workspaceId), persistence: "unknown" });
    }
  }


  async function proposeSignedPlan(input: {
    studio: LoadedStudioContext;
    planAccess: Exclude<PlanAccess, { mode: "disabled" }>;
    store: ReturnType<typeof serviceClient>;
    creatorId: string;
    workspaceId: string;
    requestId: string;
    message: string;
    conversationId: string;
    locale: SkillPlanLocale;
    contextVersion: string;
    continuation?: PlanContinuation;
    requireLookup?: boolean;
  }): Promise<PlanProposalOutcome> {
    try {
      return await withProviderDeadline(async signal => {
        const mcp = await mcpFor({
          store: input.store,
          creatorId: input.creatorId,
          workspaceId: input.workspaceId,
          requestId: input.requestId,
          signal,
        });
        const extraDefs = mcp?.defs ?? [];
        const available = buildPlanSkillRegistry(extraDefs);
        let registry = available;
        if (input.continuation) {
          const remainingLookupSkillIds = new Set(input.continuation.remaining
            .filter(step => step.kind === "lookup" && step.skillId)
            .map(step => step.skillId!));
          const includedSkillIds = new Set([...remainingLookupSkillIds].filter(skillId => available.skillIds.has(skillId)));
          registry = buildPlanSkillRegistry(
            extraDefs,
            new Set(input.continuation.completedLookupSkillIds),
            includedSkillIds,
          );
        }
        if (input.requireLookup && (!input.continuation || registry.skillIds.size === 0)) {
          return { status: "none" };
        }
        const context = buildStudioPlanningContext({
          contextVersion: input.contextVersion,
          context: input.studio.context,
        });
        const messages = buildPlanMessages({
          message: input.message,
          locale: input.locale,
          context,
          history: input.studio.history,
          registry: registry.capabilityRegistry,
          ...(input.continuation ? { continuation: input.continuation } : {}),
        });
        const reply = await input.planAccess.planner.chat({
          messages,
          tools: [],
          signal,
          sessionId: input.conversationId,
        });
        signal.throwIfAborted();
        if (!reply || !Array.isArray(reply.toolCalls) || reply.toolCalls.length) throw new Error("plan_provider_tool_call");
        const parsed = parsePlannerResponse(reply.content, registry.skillIds);
        if (parsed.status === "none") return { status: "none" };
        if (parsed.status === "invalid") return { status: "invalid" };
        if (input.continuation && !continuationAllowsPlanSteps(input.continuation, parsed.steps, input.requireLookup)) {
          return { status: "invalid" };
        }
        if (input.requireLookup && !parsed.steps.some(step => step.kind === "lookup")) {
          return { status: "invalid" };
        }
        const executionRequestId = randomUUID();
        const signed = signPlanToken({
          creatorId: input.creatorId,
          workspaceId: input.workspaceId,
          threadId: input.studio.threadId,
          conversationId: input.conversationId,
          requestId: input.requestId,
          contextVersion: input.contextVersion,
          executionRequestId,
          message: input.message,
          locale: input.locale,
          plan: { intent: parsed.intent, steps: parsed.steps },
        });
        if (!signed) return { status: "unavailable" };
        return {
          status: "plan",
          plan: {
            schemaVersion: 1,
            token: signed.token,
            executionRequestId,
            intent: parsed.intent,
            steps: parsed.steps,
            contextVersion: input.contextVersion,
            locale: input.locale,
            expiresAt: signed.expiresAt,
          },
        };
      });
    } catch {
      return { status: "unavailable" };
    }
  }

  r.post("/plans/propose", async c => {
    c.header("Cache-Control", "private, no-store");
    const planAccess = planAccessFor(c.get("workspaceId"), c.get("userId"));
    if (planAccess.mode === "disabled") return c.json({ code: "plan_disabled", error: PLAN_DISABLED_MESSAGE }, 404);
    if (!planSigningConfigured()) return c.json({ code: "PLAN_UNAVAILABLE", error: "Skill planning is unavailable. Your input is retained." }, 503);
    const input = parsePlanProposalBody(await c.req.json().catch(() => null));
    if (!input) return c.json({ code: "bad_request", error: "Use a request UUID, Studio conversation, context_version and a message of at most 4000 Unicode characters" }, 400);
    const client = userFor(c.get("jwt"));
    const store = storeFor();
    const workspaceId = c.get("workspaceId");
    const creatorId = c.get("userId");
    let studio: Awaited<ReturnType<typeof import("../lib/studio/assistantContext.js").loadStudioContext>>;
    try {
      studio = await (await import("../lib/studio/assistantContext.js")).loadStudioContext(store, client, creatorId, workspaceId, input.conversationId);
    } catch {
      return c.json({ code: "studio_unavailable", error: "Studio context or history unavailable. Your input is retained." }, 503);
    }
    if (!studio) return c.json({ code: "not_found", error: "Conversation not found. Your input is retained." }, 404);
    if (studio.contextVersion !== input.contextVersion) return c.json({ code: "PLAN_CONTEXT_CHANGED", error: PLAN_CONTEXT_CHANGED_MESSAGE }, 409);
    const outcome = await proposeSignedPlan({
      studio,
      planAccess,
      store,
      creatorId,
      workspaceId,
      requestId: input.requestId,
      message: input.message,
      conversationId: input.conversationId,
      locale: input.locale,
      contextVersion: input.contextVersion,
      ...(input.continuation ? { continuation: input.continuation } : {}),
    });
    if (outcome.status === "none") return c.json({ plan: null });
    if (outcome.status !== "plan") return c.json({ code: "PLAN_UNAVAILABLE", error: "Planning did not return a usable plan. Your input is retained." }, 503);
    console.info("[skill-plan] propose ok request " + input.requestId + " steps=" + outcome.plan.steps.length
      + (input.continuation ? " continuation=true" : ""));
    return c.json({ plan: outcome.plan });
  });

  r.post("/plans/recover", async c => {
    c.header("Cache-Control", "private, no-store");
    const planAccess = planAccessFor(c.get("workspaceId"), c.get("userId"));
    if (planAccess.mode === "disabled") return c.json({ code: "plan_disabled", error: PLAN_DISABLED_MESSAGE }, 404);
    if (!planSigningConfigured()) return c.json({ code: "PLAN_UNAVAILABLE", error: "Skill planning is unavailable. Your input is retained." }, 503);
    const input = parsePlanRecoveryBody(await c.req.json().catch(() => null));
    if (!input) return c.json({ code: "bad_request", error: "Use a saved plan recovery reference." }, 400);
    const client = userFor(c.get("jwt"));
    const store = storeFor();
    const workspaceId = c.get("workspaceId");
    const creatorId = c.get("userId");
    const unavailable = () => c.json({ code: "PLAN_RECOVERY_UNAVAILABLE", error: PLAN_RECOVERY_UNAVAILABLE_MESSAGE }, 404);

    const stored = await store.from("studio_commands")
      .select("request_id,result")
      .eq("workspace_id", workspaceId)
      .eq("creator_id", creatorId)
      .eq("action", PLAN_CONFIRMATION_ACTION)
      .eq("result->>recovery_ref", input.reference)
      .maybeSingle();
    if (stored.error) return c.json({ code: "request_store_unavailable", error: "Assistant request storage unavailable" }, 503);
    if (!stored.data) return unavailable();
    const receipt = parseStoredPlanReceipt(stored.data.result);
    const recovery = receipt?.recovery;
    if (!receipt || !recovery || recovery.ref !== input.reference
      || recovery.creatorId !== creatorId || recovery.workspaceId !== workspaceId
      || stored.data.request_id !== recovery.originalRequestId
      || Date.parse(recovery.expiresAt) <= Date.now()) return unavailable();

    const original = await store.from("assistant_requests")
      .select("message,locale,context_version,conversation_id,state")
      .eq("creator_id", creatorId)
      .eq("workspace_id", workspaceId)
      .eq("request_id", recovery.originalRequestId)
      .eq("conversation_id", recovery.conversationId)
      .eq("state", "saved")
      .maybeSingle();
    if (original.error) return c.json({ code: "request_store_unavailable", error: "Assistant request storage unavailable" }, 503);
    const savedRequest = objectRecord(original.data);
    const message = typeof savedRequest?.message === "string" ? savedRequest.message : "";
    if (!savedRequest || !message || message.length > 4000
      || savedRequest.locale !== recovery.locale || savedRequest.context_version !== recovery.contextVersion
      || savedRequest.conversation_id !== recovery.conversationId) return unavailable();

    let studio: LoadedStudioContext | undefined;
    try {
      studio = await (await import("../lib/studio/assistantContext.js")).loadStudioContext(
        store, client, creatorId, workspaceId, recovery.conversationId,
      );
    } catch {
      return c.json({ code: "studio_unavailable", error: "Studio context or history unavailable." }, 503);
    }
    if (!studio || studio.threadId !== recovery.threadId) return unavailable();
    if (studio.contextVersion !== recovery.contextVersion) {
      return c.json({ code: "PLAN_CONTEXT_CHANGED", error: PLAN_CONTEXT_CHANGED_MESSAGE }, 409);
    }
    const recoverySteps = buildPlanStepsFromStoredRecovery(receipt);
    const continuation = recoverySteps ? buildPlanContinuation({ steps: recoverySteps }, receipt.planResults) : null;
    if (!continuation || !continuation.remaining.some(step => step.kind === "lookup")) return unavailable();

    const outcome = await proposeSignedPlan({
      studio,
      planAccess,
      store,
      creatorId,
      workspaceId,
      requestId: recovery.originalRequestId,
      message,
      conversationId: recovery.conversationId,
      locale: recovery.locale,
      contextVersion: recovery.contextVersion,
      continuation,
      requireLookup: true,
    });
    if (outcome.status === "none") return c.json({ plan: null, message, instruction: recovery.instruction ?? "" });
    if (outcome.status !== "plan") return c.json({ code: "PLAN_UNAVAILABLE", error: "Planning did not return a usable plan. Your input is retained." }, 503);
    console.info("[skill-plan] recover ok request " + recovery.originalRequestId + " steps=" + outcome.plan.steps.length);
    return c.json({ plan: outcome.plan, message, instruction: recovery.instruction ?? "" });
  });

  r.post("/chat", async (c) => {
    const out = await handleAssistantChat(c);
    return c.json(out.body as never, out.status as never);
  });

  // SSE: progress events and answer deltas while generating; the final event is the same payload as /chat.
  r.post("/chat/stream", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      try {
        const out = await handleAssistantChat(c, async (event) => {
          if (event.type === "delta") await stream.writeSSE({ event: "delta", data: JSON.stringify({ text: event.text }) });
          else await stream.writeSSE({ event: "progress", data: JSON.stringify({ step: event.step }) });
        });
        await stream.writeSSE({ event: "done", data: JSON.stringify(out.body) });
      } catch {
        await stream.writeSSE({ event: "error", data: JSON.stringify({ code: "stream_failed" }) });
      }
    });
  });

  r.get("/progress/:id", async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "Invalid request", code: "bad_request" }, 400);
    const steps = await loadAssistantProgress(storeFor(), id, c.get("userId"), c.get("workspaceId"));
    return c.json({ steps });
  });
  r.get("/requests/:id", async (c) => {
    if (!UUID.test(c.req.param("id"))) return c.json({ error: "Invalid request", code: "bad_request" }, 400);
    const result = await userFor(c.get("jwt")).rpc("get_assistant_request", { p_workspace: c.get("workspaceId"), p_request: c.req.param("id") });
    if (result.error) return c.json({ error: "Request status unavailable", code: "request_store_unavailable" }, 503);
    if (!result.data) return c.json({ error: "Not found", code: "not_found" }, 404);
    return c.json(result.data);
  });
  r.get("/conversations", async (c) => {
    const { data, error } = await userFor(c.get("jwt")).from("assistant_conversations")
      .select("id, started_at, last_message_at").eq("creator_id", c.get("userId")).eq("workspace", c.get("workspaceId"))
      .order("last_message_at", { ascending: false });
    if (error) return c.json({ error: "Conversation history unavailable", code: "history_unavailable" }, 503);
    return c.json({ conversations: data ?? [] });
  });
  return r;
}
