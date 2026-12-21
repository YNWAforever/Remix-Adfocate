// @vitest-environment node
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../app.js";
import { defaultBrand } from "../../src/lib/studio/brand.js";
import { liveProvider, type AssistantProvider } from "../lib/assistant/chat.js";

const clients = vi.hoisted(() => ({ user: null as unknown, store: null as unknown }));
vi.mock("../lib/supabase.js", () => ({
  makeUserClient: () => clients.user,
  serviceClient: () => clients.store,
}));

import { assistantRoutes, type AssistantRouteClients } from "../routes/assistant.js";
import { loadStudioContext } from "../lib/studio/assistantContext.js";
import { verifyPlanToken } from "../lib/assistant/planToken.js";
import { STUDIO_TOOL_DEFS } from "../lib/assistant/tools.js";

const KEY = Buffer.alloc(32, 14).toString("base64");
const CREATOR = "11111111-1111-4111-8111-111111111111";
const WORKSPACE = "22222222-2222-4222-8222-222222222222";
const CONVERSATION = "33333333-3333-4333-8333-333333333333";
const PROPOSE_REQUEST = "44444444-4444-4444-8444-444444444444";
const CHAT_REQUEST = "55555555-5555-4555-8555-555555555555";
const THREAD = "66666666-6666-4666-8666-666666666666";
const BRAND = "77777777-7777-4777-8777-777777777777";
const MISSION = "88888888-8888-4888-8888-888888888888";
const SOURCE = "99999999-9999-4999-8999-999999999999";
const MESSAGE = "Check my points and draft a caption for our coffee shop.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;
type Reply = { content: string | null; toolCalls: Array<{ id: string; name: string; arguments: string }> };

const draft = {
  needs_plan: true,
  intent: "Check your points, then draft a caption.",
  steps: [
    { kind: "lookup", skillId: "get_my_points", title: "Check your points", detail: "Reads your points balance" },
    { kind: "creative", title: "Draft a caption", detail: "Creative work in this reply" },
  ],
};
const recoveryDraft = {
  needs_plan: true,
  intent: "Check your points and missions, then draft a caption.",
  steps: [
    { kind: "lookup", skillId: "get_my_points", title: "Check your points", detail: "Reads your points balance" },
    { kind: "lookup", skillId: "get_my_saved_briefs", title: "Review saved briefs", detail: "Reads saved briefs" },
    { kind: "lookup", skillId: "get_my_missions", title: "Check your missions", detail: "Reads your missions" },
    { kind: "creative", title: "Draft a caption", detail: "Creative work in this reply" },
  ],
};
const recoveryFollowup = {
  needs_plan: true,
  intent: "Retry the unavailable mission lookup and refresh the caption.",
  steps: [
    { kind: "lookup", skillId: "get_my_missions", title: "Check your missions", detail: "Reads your missions" },
    { kind: "creative", title: "Refresh the caption", detail: "Creative work in this reply" },
  ],
};
const toolCall = (name: string, args = "{}") => ({ id: "call_" + name, name, arguments: args });

function setup() {
  const tables: Record<string, Row[]> = {
    studio_threads: [{ id: THREAD, conversation_id: CONVERSATION, creator_id: CREATOR, workspace_id: WORKSPACE, title: "Coffee brief", topic: "creation", mission_id: MISSION, brand_id: BRAND, revision: 0 }],
    studio_brand_profiles: [{
      id: BRAND, creator_id: CREATOR, workspace_id: WORKSPACE, revision: 1,
      profile: { ...defaultBrand.profile, name: "Island Coffee", business: "SECRET BUSINESS", memoryEnabled: true, memories: ["SECRET MEMORY"] },
    }],
    studio_sources: [{
      id: SOURCE, thread_id: THREAD, creator_id: CREATOR, workspace_id: WORKSPACE, title: "Source title",
      content: "SECRET SOURCE BODY", kind: "manual", shareable: false, status: "unverified", revoked_at: null,
      created_at: "2026-12-15T00:00:00.000Z", question: "What works?", platform: "instagram", region: "HK",
      language: "zh-Hant", observed_at: "2026-12-14T00:00:00.000Z",
    }],
    missions: [{
      id: MISSION, workspace_id: WORKSPACE, slug: "coffee", title: "Coffee mission", description: "SECRET MISSION DESCRIPTION",
      platforms: ["instagram"], deliverables: ["caption"], deadline: null, requirements: "SECRET REQUIREMENT", dos: [], donts: [], key_messages: [],
    }],
    assistant_requests: [],
    assistant_messages: [],
    assistant_progress: [],
    assistant_tool_traces: [],
    studio_commands: [],
    point_balances: [{ balance: 120 }],
    mission_submissions: [],
    mcp_servers: [],
    mcp_call_audit: [],
  };
  const reads: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const inserts: Array<{ table: string; value: Row }> = [];
  const upserts: Array<{ table: string; value: Row }> = [];
  const from = (table: string) => {
    const read = { table, filters: [] as Array<[string, unknown]> };
    reads.push(read);
    let single = false;
    let updateValues: Row | null = null;
    const query: Record<string, unknown> = {
      select() { return query; },
      eq(key: string, value: unknown) {
        read.filters.push([key, value]);
        return query;
      },
      is(key: string, value: unknown) { read.filters.push([key, value]); return query; },
      order() { return query; },
      limit() { return query; },
      maybeSingle() { single = true; return query; },
      update(value: Row) { updateValues = value; return query; },
      insert(value: Row) {
        inserts.push({ table, value });
        if (table === "studio_commands" && (tables[table] ?? []).some(row =>
          row.workspace_id === value.workspace_id && row.creator_id === value.creator_id && row.request_id === value.request_id)) {
          return Promise.resolve({ data: null, error: { code: "23505", message: "duplicate key" } });
        }
        tables[table]?.push(value);
        return Promise.resolve({ data: null, error: null });
      },
      upsert(value: Row) { upserts.push({ table, value }); return Promise.resolve({ data: null, error: null }); },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        const matches = (tables[table] ?? []).filter(row => read.filters.every(([key, value]) => {
          if (key.startsWith("result->>")) return (row.result as Row | undefined)?.[key.slice("result->>".length)] === value;
          return row[key] === value;
        }));
        if (updateValues) {
          for (const row of matches) Object.assign(row, updateValues);
          return Promise.resolve({ data: single ? matches[0] ?? null : matches, error: null }).then(resolve, reject);
        }
        return Promise.resolve({ data: single ? matches[0] ?? null : matches, error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  const requests = new Map<string, { payloadHash: string; conversation: unknown; state: "reserved" | "generating" | "saved" | "unknown"; result?: Row }>();
  const rpcCalls: Array<{ name: string; args: Row }> = [];
  const rpc = vi.fn(async (name: string, args: Row) => {
    rpcCalls.push({ name, args });
    if (name === "reserve_assistant_request") {
      const id = String(args.p_request);
      const payloadHash = JSON.stringify({ message: args.p_message, locale: args.p_locale, conversation: args.p_conversation, context: args.p_context_version });
      const existing = requests.get(id);
      if (existing) {
        if (existing.payloadHash !== payloadHash) return { data: null, error: { message: "IDEMPOTENCY_CONFLICT" } };
        if (existing.state === "saved" && existing.result) return { data: { action: "replay", result: existing.result }, error: null };
        if (existing.state !== "reserved") return { data: { action: "wait", request_id: id, persistence: "unknown" }, error: null };
        return { data: { action: "reserved", request_id: id }, error: null };
      }
      requests.set(id, { payloadHash, conversation: args.p_conversation, state: "reserved" });
      tables.assistant_requests?.push({
        creator_id: args.p_creator, workspace_id: args.p_workspace, request_id: id,
        message: args.p_message, locale: args.p_locale, context_version: args.p_context_version,
        conversation_id: args.p_conversation, state: "reserved", result: null,
      });
      return { data: { action: "reserved", request_id: id }, error: null };
    }
    if (name === "claim_assistant_request") {
      const existing = requests.get(String(args.p_request));
      if (!existing || existing.state !== "reserved") return { data: false, error: null };
      existing.state = "generating";
      return { data: true, error: null };
    }
    if (name === "save_assistant_turn") {
      const id = String(args.p_request);
      const existing = requests.get(id);
      const result = {
        answer: args.p_answer, citations: args.p_citations, persistence: "saved",
        conversation_id: existing?.conversation ?? CONVERSATION, request_id: id,
      };
      if (existing) {
        existing.state = "saved";
        existing.result = result;
        const row = tables.assistant_requests?.find(value => value.request_id === id);
        if (row) Object.assign(row, { state: "saved", result });
      }
      return { data: result, error: null };
    }
    if (name === "mark_assistant_request_unknown") {
      const existing = requests.get(String(args.p_request));
      if (existing && existing.state !== "saved") existing.state = "unknown";
      const row = tables.assistant_requests?.find(value => value.request_id === args.p_request);
      if (row && row.state !== "saved") row.state = "unknown";
      return { data: null, error: null };
    }
    return { data: null, error: { message: "UNEXPECTED_RPC" } };
  });
  const store = { from, rpc };
  const user = { from };
  clients.store = store as never;
  clients.user = user as never;
  return { tables, reads, inserts, upserts, rpc, rpcCalls, store, user };
}

function mockProvider(replies: Reply[] = []) {
  const chat = vi.fn<AssistantProvider["chat"]>();
  for (const reply of replies) chat.mockResolvedValueOnce(reply);
  chat.mockResolvedValue({ content: "Fallback answer", toolCalls: [] });
  return { provider: { chat, embed: vi.fn() } as AssistantProvider, chat };
}

function planner(content: unknown = draft) {
  const chat = vi.fn<AssistantProvider["chat"]>(async () => ({
    content: typeof content === "string" ? content : JSON.stringify(content), toolCalls: [],
  }));
  return { provider: { chat, embed: vi.fn() } as AssistantProvider, chat };
}

function makeApp(
  executor?: AssistantProvider,
  planProvider?: AssistantProvider,
  actor: { userId: string; workspaceId: string } = { userId: CREATOR, workspaceId: WORKSPACE },
  clients?: AssistantRouteClients,
) {
  const route = assistantRoutes(executor, planProvider, clients);
  return new Hono<Env>()
    .use("*", async (c, next) => {
      c.set("jwt", "test-jwt");
      c.set("userId", actor.userId);
      c.set("workspaceId", actor.workspaceId);
      await next();
    })
    .route("/assistant", route);
}

function post(app: Hono<Env>, path: string, body: unknown) {
  return app.request("/assistant" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function propose(app: Hono<Env>, fixture: ReturnType<typeof setup>, overrides: Row = {}) {
  const context = await loadStudioContext(fixture.store as never, fixture.user as never, CREATOR, WORKSPACE, CONVERSATION);
  const response = await post(app, "/plans/propose", {
    message: MESSAGE,
    client_request_id: PROPOSE_REQUEST,
    conversation_id: CONVERSATION,
    locale: "en",
    context_version: context?.contextVersion,
    ...overrides,
  });
  const body = await response.json() as { plan?: Record<string, unknown> | null; code?: string };
  return { response, body, plan: body.plan, contextVersion: context!.contextVersion };
}

function recover(app: Hono<Env>, recoveryRef: unknown) {
  return post(app, "/plans/recover", { recovery_ref: recoveryRef });
}

async function confirm(app: Hono<Env>, plan: unknown, overrides: Row = {}) {
  const executionRequestId = plan && typeof plan === "object" && typeof (plan as Row).executionRequestId === "string"
    ? String((plan as Row).executionRequestId)
    : CHAT_REQUEST;
  const response = await post(app, "/chat", {
    message: MESSAGE,
    client_request_id: executionRequestId,
    conversation_id: CONVERSATION,
    locale: "en",
    plan,
    selected_step_ids: ["step-1", "step-2"],
    instruction: "Keep it warm and practical.",
    ...overrides,
  });
  return { response, body: await response.json() as Row };
}

async function seedStoredRecovery(options: {
  planProvider?: ReturnType<typeof planner>;
  executorReplies?: Reply[];
  clients?: AssistantRouteClients;
  planDraft?: unknown;
  selected?: string[];
  actor?: { userId: string; workspaceId: string };
} = {}) {
  const fixture = setup();
  const planProvider = options.planProvider ?? planner(options.planDraft ?? recoveryDraft);
  const executor = mockProvider(options.executorReplies ?? [
    { content: null, toolCalls: [toolCall("get_my_points")] },
    { content: "Points checked and caption ready.", toolCalls: [] },
  ]);
  const app = makeApp(executor.provider, planProvider.provider, options.actor, options.clients);
  const proposed = await propose(app, fixture);
  const confirmed = await confirm(app, proposed.plan, {
    selected_step_ids: options.selected ?? ["step-1", "step-3", "step-4"],
  });
  expect(confirmed.response.status).toBe(200);
  const stored = fixture.tables.studio_commands.at(-1)?.result as Row;
  const recoveryRef = String(stored?.recovery_ref ?? "");
  planProvider.chat.mockClear();
  executor.chat.mockClear();
  return { fixture, planProvider, executor, app, plan: proposed.plan!, recoveryRef, stored };
}

beforeEach(() => {
  vi.stubEnv("STUDIO_THREADS", "true");
  vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
  vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "false");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("signed Skill Planner routes", () => {
  it("stays disabled without both explicit mock providers, regardless of Studio env flags", async () => {
    const fixture = setup();
    vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "true");
    vi.stubEnv("STUDIO_ASSISTANT_PROPOSAL_EXECUTION", "true");
    const app = makeApp();
    const proposed = await post(app, "/plans/propose", {
      message: MESSAGE, client_request_id: PROPOSE_REQUEST, conversation_id: CONVERSATION, locale: "en", context_version: "studio:any",
    });
    expect(proposed.status).toBe(404);
    expect(await proposed.json()).toMatchObject({ code: "plan_disabled" });
    const confirmed = await post(app, "/chat", {
      message: MESSAGE, client_request_id: CHAT_REQUEST, conversation_id: CONVERSATION, locale: "en",
      plan: {}, selected_step_ids: ["step-1"],
    });
    expect(confirmed.status).toBe(404);
    expect(await confirmed.json()).toMatchObject({ code: "plan_disabled" });
    expect(fixture.rpc).not.toHaveBeenCalled();

    const liveSpy = vi.spyOn(liveProvider, "chat");
    const withLiveExecutor = await post(makeApp(liveProvider, planner().provider), "/plans/propose", {
      message: MESSAGE, client_request_id: PROPOSE_REQUEST, conversation_id: CONVERSATION, locale: "en", context_version: "studio:any",
    });
    expect(withLiveExecutor.status).toBe(404);
    expect(liveSpy).not.toHaveBeenCalled();
    liveSpy.mockRestore();

    const onlyExecutor = mockProvider();
    const oneProvider = await post(makeApp(onlyExecutor.provider), "/plans/propose", {
      message: MESSAGE, client_request_id: PROPOSE_REQUEST, conversation_id: CONVERSATION, locale: "en", context_version: "studio:any",
    });
    expect(oneProvider.status).toBe(404);
    expect(onlyExecutor.chat).not.toHaveBeenCalled();
    const onlyPlanner = planner();
    const onePlanner = await post(makeApp(undefined, onlyPlanner.provider), "/chat", {
      message: MESSAGE, client_request_id: CHAT_REQUEST, conversation_id: CONVERSATION, locale: "en",
      plan: {}, selected_step_ids: ["step-1"],
    });
    expect(onePlanner.status).toBe(404);
    expect(onlyPlanner.chat).not.toHaveBeenCalled();
  });

  it("admits only an exact preview actor and threads its conversation ID into injected providers", async () => {
    const fixture = setup();
    const previewPlanner = planner();
    const previewExecutor = mockProvider([
      { content: null, toolCalls: [toolCall("get_my_points")] },
      { content: "Preview confirmed.", toolCalls: [] },
    ]);
    const preview = {
      planner: previewPlanner.provider,
      executor: previewExecutor.provider,
      allows: (workspaceId: string, creatorId: string) => workspaceId === WORKSPACE && creatorId === CREATOR,
    };
    const app = makeApp(undefined, undefined, { userId: CREATOR, workspaceId: WORKSPACE }, {
      skillPlannerPreview: preview,
    });
    const { response, plan } = await propose(app, fixture);
    expect(response.status).toBe(200);
    expect(plan).toBeTruthy();
    expect(previewPlanner.chat).toHaveBeenCalledOnce();
    expect(previewPlanner.chat.mock.calls[0][0].sessionId).toBe(CONVERSATION);
    expect(previewPlanner.chat.mock.calls[0][0].tools).toEqual([]);

    const confirmed = await confirm(app, plan);
    expect(confirmed.response.status).toBe(200);
    expect(confirmed.body.answer).toBe("Preview confirmed.");
    expect(previewExecutor.chat).toHaveBeenCalledTimes(2);
    expect(previewExecutor.chat.mock.calls.every(call => call[0].sessionId === CONVERSATION)).toBe(true);

    const deniedFixture = setup();
    const deniedApp = makeApp(undefined, undefined, {
      userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      workspaceId: WORKSPACE,
    }, { skillPlannerPreview: preview });
    const denied = await post(deniedApp, "/plans/propose", {
      message: MESSAGE,
      client_request_id: PROPOSE_REQUEST,
      conversation_id: CONVERSATION,
      locale: "en",
      context_version: "studio:any",
    });
    expect(denied.status).toBe(404);
    expect(await denied.json()).toMatchObject({ code: "plan_disabled" });
    expect(previewPlanner.chat).toHaveBeenCalledOnce();
    expect(deniedFixture.rpc).not.toHaveBeenCalled();
  });

  it("proposes a server-signed plan with zero tools and does not expose source, memory or mission text", async () => {
    const fixture = setup();
    const planProvider = planner();
    const app = makeApp(mockProvider().provider, planProvider.provider);
    const { response, plan, contextVersion } = await propose(app, fixture);
    expect(response.status).toBe(200);
    expect(plan).toMatchObject({
      schemaVersion: 1,
      intent: "Check your points, then draft a caption.",
      contextVersion,
      locale: "en",
    });
    expect(String(plan!.executionRequestId)).toMatch(UUID);
    expect((plan!.steps as Row[]).map(step => [step.id, step.kind, step.skillId])).toEqual([
      ["step-1", "lookup", "get_my_points"],
      ["step-2", "creative", undefined],
    ]);
    const payload = verifyPlanToken(String(plan!.token));
    expect(payload).toMatchObject({
      creatorId: CREATOR, workspaceId: WORKSPACE, threadId: THREAD, conversationId: CONVERSATION,
      requestId: PROPOSE_REQUEST, executionRequestId: plan!.executionRequestId, contextVersion, locale: "en",
    });
    expect(Date.parse(String(plan!.expiresAt)) - payload!.iat).toBeLessThanOrEqual(10 * 60_000);
    expect(fixture.rpc).not.toHaveBeenCalled();

    expect(planProvider.chat).toHaveBeenCalledOnce();
    const request = planProvider.chat.mock.calls[0][0];
    expect(request.tools).toEqual([]);
    const serialized = JSON.stringify(request.messages);
    expect(serialized).toContain(MESSAGE);
    expect(serialized).toContain("get_my_points");
    expect(serialized).not.toContain("SECRET BUSINESS");
    expect(serialized).not.toContain("SECRET MEMORY");
    expect(serialized).not.toContain("SECRET SOURCE BODY");
    expect(serialized).not.toContain("SECRET MISSION DESCRIPTION");
    expect(serialized).not.toContain("SECRET REQUIREMENT");
  });

  it("returns null for requests that explicitly need no plan and rejects stale proposal context", async () => {
    const fixture = setup();
    const noPlan = planner({ needs_plan: false });
    const app = makeApp(mockProvider().provider, noPlan.provider);
    const none = await propose(app, fixture);
    expect(none.response.status).toBe(200);
    expect(none.body).toEqual({ plan: null });
    expect(fixture.rpc).not.toHaveBeenCalled();

    const stale = planner();
    const staleApp = makeApp(mockProvider().provider, stale.provider);
    const response = await post(staleApp, "/plans/propose", {
      message: MESSAGE, client_request_id: PROPOSE_REQUEST, conversation_id: CONVERSATION, locale: "en", context_version: "studio:stale",
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PLAN_CONTEXT_CHANGED" });
    expect(stale.chat).not.toHaveBeenCalled();
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("guides a fresh signed plan for remaining work and excludes completed lookup skills", async () => {
    const fixture = setup();
    const planProvider = planner();
    const app = makeApp(mockProvider().provider, planProvider.provider);
    const continuation = {
      completedLookupSkillIds: ["get_my_missions"],
      completedCreative: true,
      remaining: [{ kind: "lookup", skillId: "get_my_points", title: "Check points", detail: "Reads your points balance", status: "unavailable" }],
    };
    const { response, plan } = await propose(app, fixture, { continuation });
    expect(response.status).toBe(200);
    expect(plan).toBeTruthy();
    expect(planProvider.chat).toHaveBeenCalledOnce();
    const prompt = planProvider.chat.mock.calls[0][0];
    expect(prompt.tools).toEqual([]);
    expect(prompt.messages[0].content).toContain("Continuation metadata lists work already attempted");
    expect(prompt.messages[1].content).toContain('"continuation"');
    expect(prompt.messages[1].content).toContain("get_my_missions");
    const allowedLine = String(prompt.messages[0].content).split("Allowed read-only skills: ")[1];
    const allowedSkills = JSON.parse(allowedLine) as Array<{ id: string }>;
    expect(allowedSkills.some(skill => skill.id === "get_my_missions")).toBe(false);
    expect(allowedSkills.some(skill => skill.id === "get_my_points")).toBe(true);
    expect((plan!.steps as Row[]).map(step => step.skillId)).toEqual(["get_my_points", undefined]);
  });

  it("rejects malformed or capability-expanding continuation hints before calling a provider", async () => {
    const fixture = setup();
    const planProvider = planner();
    const app = makeApp(mockProvider().provider, planProvider.provider);
    const malformed = await propose(app, fixture, {
      continuation: { completedLookupSkillIds: [], completedCreative: false, remaining: [{ kind: "lookup", title: "No skill", detail: "Invalid", status: "unavailable" }] },
    });
    expect(malformed.response.status).toBe(400);
    expect(planProvider.chat).not.toHaveBeenCalled();

    const completedSkill = planner();
    const repeated = makeApp(mockProvider().provider, completedSkill.provider);
    const rejected = await propose(repeated, fixture, {
      continuation: {
        completedLookupSkillIds: ["get_my_points"], completedCreative: false,
        remaining: [{ kind: "lookup", skillId: "get_my_points", title: "Check points", detail: "Reads your points balance", status: "unavailable" }],
      },
    });
    expect(rejected.response.status).toBe(503);
    expect(rejected.body).toMatchObject({ code: "PLAN_UNAVAILABLE" });
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("rejects planner tool calls and invalid or write steps without signing or running tools", async () => {
    const variants: Array<{ name: string; reply: Reply }> = [
      { name: "tool call", reply: { content: JSON.stringify(draft), toolCalls: [toolCall("get_my_points")] } },
      { name: "write skill", reply: { content: JSON.stringify({ ...draft, steps: [{ kind: "lookup", skillId: "save_brief", title: "Save brief", detail: "Writes" }, draft.steps[1]] }), toolCalls: [] } },
      { name: "malformed", reply: { content: "not json", toolCalls: [] } },
    ];
    for (const variant of variants) {
      const fixture = setup();
      const chat = vi.fn<AssistantProvider["chat"]>(async () => variant.reply);
      const planProvider = { provider: { chat, embed: vi.fn() } as AssistantProvider, chat };
      const executor = mockProvider();
      const app = makeApp(executor.provider, planProvider.provider);
      const { response, body } = await propose(app, fixture);
      expect(response.status, variant.name).toBe(503);
      expect(body, variant.name).toMatchObject({ code: "PLAN_UNAVAILABLE" });
      expect(chat.mock.calls[0][0].tools, variant.name).toEqual([]);
      expect(executor.chat, variant.name).not.toHaveBeenCalled();
      expect(fixture.rpc, variant.name).not.toHaveBeenCalled();
    }
  });

  it("never enables planning without a configured signing key", async () => {
    const fixture = setup();
    const planProvider = planner();
    const app = makeApp(mockProvider().provider, planProvider.provider);
    vi.stubEnv("PROPOSAL_SIGNING_KEY", "");
    const response = await post(app, "/plans/propose", {
      message: MESSAGE, client_request_id: PROPOSE_REQUEST, conversation_id: CONVERSATION, locale: "en",
      context_version: "studio:any",
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "PLAN_UNAVAILABLE" });
    expect(planProvider.chat).not.toHaveBeenCalled();
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("runs only the selected approved lookup in one saved turn and replays idempotently", async () => {
    const fixture = setup();
    vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "true");
    const planProvider = planner();
    const executor = mockProvider([
      { content: null, toolCalls: [toolCall("get_my_points")] },
      { content: "You have 120 points. Caption: First pour, one detail.", toolCalls: [] },
    ]);
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan, contextVersion } = await propose(app, fixture);
    const { response, body } = await confirm(app, plan);
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ persistence: "saved", tools_used: ["get_my_points"], answer: "You have 120 points. Caption: First pour, one detail." });
    expect(body.plan_results).toEqual([
      { stepId: "step-1", status: "completed" },
      { stepId: "step-2", status: "completed" },
    ]);
    expect(body.plan_receipt).toEqual({
      intent: draft.intent,
      locale: "en",
      steps: [
        { id: "step-1", title: "Check your points", detail: "Reads your points balance", kind: "lookup", status: "completed" },
        { id: "step-2", title: "Draft a caption", detail: "Creative work in this reply", kind: "creative", status: "completed" },
      ],
    });
    expect(executor.chat).toHaveBeenCalledTimes(2);
    const firstRun = executor.chat.mock.calls[0][0];
    expect(firstRun.tools?.map(tool => tool.function.name)).toEqual(["get_my_points"]);
    expect(firstRun.messages[0].content).toContain("The creator approved this plan");
    expect(firstRun.messages[0].content).toContain("Keep it warm and practical.");
    expect(firstRun.messages[0].content).toContain("Only the provided selected read-only tools may be called");
    expect(firstRun.messages[0].content).not.toContain("propose_brief");
    expect(fixture.reads.filter(read => read.table === "point_balances")).toHaveLength(1);
    expect(fixture.reads.filter(read => read.table === "mission_submissions")).toHaveLength(0);
    expect(fixture.rpcCalls.map(call => call.name)).toEqual(["reserve_assistant_request", "claim_assistant_request", "save_assistant_turn"]);
    expect(fixture.rpcCalls[0].args.p_context_version).toBe(contextVersion);

    const replay = await confirm(app, plan);
    expect(replay.response.status).toBe(200);
    expect(replay.body.answer).toBe("You have 120 points. Caption: First pour, one detail.");
    expect(replay.body.tools_used).toEqual(["get_my_points"]);
    expect(replay.body.plan_results).toEqual(body.plan_results);
    expect(replay.body.plan_receipt).toEqual(body.plan_receipt);
    expect(executor.chat).toHaveBeenCalledTimes(2);
    expect(fixture.rpcCalls.filter(call => call.name === "save_assistant_turn")).toHaveLength(1);

    const freshRequest = await confirm(app, plan, { client_request_id: crypto.randomUUID() });
    expect(freshRequest.response.status).toBe(409);
    expect(freshRequest.body).toMatchObject({ code: "PLAN_REQUEST_MISMATCH" });
    expect(executor.chat).toHaveBeenCalledTimes(2);
    expect(fixture.rpcCalls.filter(call => call.name === "save_assistant_turn")).toHaveLength(1);
  });

  it("binds one execution ID to the confirmed steps and instruction before replay", async () => {
    const fixture = setup();
    const planProvider = planner();
    const executor = mockProvider([
      { content: null, toolCalls: [toolCall("get_my_points")] },
      { content: "You have 120 points. Caption: First pour, one detail.", toolCalls: [] },
    ]);
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);
    const first = await confirm(app, plan);
    expect(first.response.status).toBe(200);
    expect(executor.chat).toHaveBeenCalledTimes(2);
    expect(fixture.tables.studio_commands).toHaveLength(1);
    expect(fixture.tables.studio_commands[0]).toMatchObject({
      workspace_id: WORKSPACE, creator_id: CREATOR, request_id: plan!.executionRequestId,
      action: "skill_plan_confirmation", payload: { version: 1 },
    });
    expect(JSON.stringify(fixture.tables.studio_commands[0])).not.toContain("warm");

    const same = await confirm(app, plan);
    expect(same.response.status).toBe(200);
    expect(same.body.answer).toBe(first.body.answer);
    expect(executor.chat).toHaveBeenCalledTimes(2);
    const rpcCountAfterReplay = fixture.rpcCalls.length;

    const changedInstruction = await confirm(app, plan, { instruction: "Make it urgent instead." });
    expect(changedInstruction.response.status).toBe(409);
    expect(changedInstruction.body).toMatchObject({ code: "PLAN_REQUEST_MISMATCH" });
    const changedSelection = await confirm(app, plan, { selected_step_ids: ["step-2"] });
    expect(changedSelection.response.status).toBe(409);
    expect(changedSelection.body).toMatchObject({ code: "PLAN_REQUEST_MISMATCH" });
    expect(executor.chat).toHaveBeenCalledTimes(2);
    expect(fixture.rpcCalls).toHaveLength(rpcCountAfterReplay);
  });

  it("stores an opaque recovery binding for remaining lookups without projecting private metadata", async () => {
    const seeded = await seedStoredRecovery();
    expect(seeded.recoveryRef).toMatch(UUID);
    expect(seeded.recoveryRef).not.toBe(seeded.plan.executionRequestId);
    expect(seeded.stored).toMatchObject({
      confirmed: true,
      plan_results: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "skipped" },
        { stepId: "step-3", status: "unavailable" },
        { stepId: "step-4", status: "completed" },
      ],
      recovery_ref: seeded.recoveryRef,
      recovery: {
        version: 1,
        ref: seeded.recoveryRef,
        creatorId: CREATOR,
        workspaceId: WORKSPACE,
        threadId: THREAD,
        conversationId: CONVERSATION,
        originalRequestId: seeded.plan.executionRequestId,
        locale: "en",
        instruction: "Keep it warm and practical.",
        lookupSkills: [
          { stepId: "step-1", skillId: "get_my_points" },
          { stepId: "step-2", skillId: "get_my_saved_briefs" },
          { stepId: "step-3", skillId: "get_my_missions" },
        ],
      },
    });
    const recovery = seeded.stored.recovery as Row;
    expect(Date.parse(String(recovery.expiresAt))).toBeGreaterThan(Date.now());
    expect(seeded.fixture.tables.assistant_requests.find(row => row.request_id === seeded.plan.executionRequestId))
      .toMatchObject({ state: "saved", message: MESSAGE });

    const immediate = await confirm(seeded.app, seeded.plan, { selected_step_ids: ["step-1", "step-3", "step-4"] });
    expect(immediate.body.plan_receipt).not.toHaveProperty("recoveryRef");
    expect(JSON.stringify(immediate.body.plan_receipt)).not.toContain("get_my_points");
    expect(JSON.stringify(immediate.body.plan_receipt)).not.toContain("warm and practical");
  });

  it("recovers only remaining lookup work into a fresh signed plan and requires explicit confirmation", async () => {
    const planProvider = planner();
    planProvider.chat
      .mockResolvedValueOnce({ content: JSON.stringify(recoveryDraft), toolCalls: [] })
      .mockResolvedValueOnce({ content: JSON.stringify(recoveryFollowup), toolCalls: [] });
    const seeded = await seedStoredRecovery({
      planProvider,
      executorReplies: [
        { content: null, toolCalls: [toolCall("get_my_points")] },
        { content: "First answer.", toolCalls: [] },
        { content: null, toolCalls: [toolCall("get_my_missions")] },
        { content: "Follow-up answer.", toolCalls: [] },
      ],
    });
    const savedBefore = seeded.fixture.rpcCalls.filter(call => call.name === "save_assistant_turn").length;

    const response = await recover(seeded.app, seeded.recoveryRef);
    expect(response.status).toBe(200);
    const body = await response.json() as Row;
    expect(body.message).toBe(MESSAGE);
    expect(body.instruction).toBe("Keep it warm and practical.");
    const plan = body.plan as Row;
    expect(plan.executionRequestId).toMatch(UUID);
    expect(plan.executionRequestId).not.toBe(seeded.plan.executionRequestId);
    expect((plan.steps as Row[]).map(step => [step.kind, step.skillId])).toEqual([
      ["lookup", "get_my_missions"],
      ["creative", undefined],
    ]);
    expect(verifyPlanToken(String(plan.token))).toMatchObject({
      creatorId: CREATOR,
      workspaceId: WORKSPACE,
      threadId: THREAD,
      conversationId: CONVERSATION,
      requestId: seeded.plan.executionRequestId,
      executionRequestId: plan.executionRequestId,
      contextVersion: seeded.plan.contextVersion,
      locale: "en",
    });
    expect(planProvider.chat).toHaveBeenCalledOnce();
    const recoveryRequest = planProvider.chat.mock.calls[0][0];
    expect(recoveryRequest.tools).toEqual([]);
    expect(recoveryRequest.sessionId).toBe(CONVERSATION);
    const allowedLine = String(recoveryRequest.messages[0].content).split("Allowed read-only skills: ")[1];
    const allowedSkills = JSON.parse(allowedLine) as Array<{ id: string }>;
    expect(allowedSkills.map(skill => skill.id)).toEqual(["get_my_missions"]);
    const plannerInput = JSON.parse(String(recoveryRequest.messages[1].content)) as Row;
    expect(plannerInput.continuation).toMatchObject({
      completedLookupSkillIds: ["get_my_points"],
      completedCreative: true,
      remaining: [{ kind: "lookup", skillId: "get_my_missions", status: "unavailable" }],
    });
    expect(JSON.stringify(plannerInput.continuation)).not.toContain("get_my_saved_briefs");
    expect(seeded.executor.chat).not.toHaveBeenCalled();
    expect(seeded.fixture.rpcCalls.filter(call => call.name === "save_assistant_turn")).toHaveLength(savedBefore);

    const confirmed = await confirm(seeded.app, plan);
    expect(confirmed.response.status).toBe(200);
    expect(confirmed.body.answer).toBe("Follow-up answer.");
    expect(seeded.executor.chat).toHaveBeenCalledTimes(2);
    expect(seeded.executor.chat.mock.calls[0][0].tools?.map(tool => tool.function.name)).toEqual(["get_my_missions"]);
    expect(seeded.fixture.reads.filter(read => read.table === "point_balances")).toHaveLength(1);
    expect(seeded.fixture.rpcCalls.filter(call => call.name === "save_assistant_turn")).toHaveLength(savedBefore + 1);
  });

  it("rejects malformed, wrong-scope, expired, unsaved and stale-context recovery references before planning", async () => {
    for (const invalid of [undefined, "", "not-a-uuid", "11111111-1111-4111-8111-11111111111"]) {
      const seeded = await seedStoredRecovery();
      const response = await recover(seeded.app, invalid);
      expect(response.status, String(invalid)).toBe(400);
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
    }

    for (const scope of [
      { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspaceId: WORKSPACE },
      { userId: CREATOR, workspaceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    ]) {
      const seeded = await seedStoredRecovery();
      const other = makeApp(seeded.executor.provider, seeded.planProvider.provider, scope);
      const response = await recover(other, seeded.recoveryRef);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "PLAN_RECOVERY_UNAVAILABLE" });
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
      expect(seeded.fixture.rpcCalls).toHaveLength(3);
    }

    {
      const seeded = await seedStoredRecovery();
      const row = seeded.fixture.tables.studio_commands.at(-1)!;
      (row.result as Row).recovery = { ...(row.result as Row).recovery as Row, threadId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" };
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(404);
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
    }

    {
      const seeded = await seedStoredRecovery();
      const recovery = seeded.stored.recovery as Row;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.parse(String(recovery.expiresAt)) + 1);
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "PLAN_RECOVERY_UNAVAILABLE" });
      vi.useRealTimers();
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
    }

    {
      const seeded = await seedStoredRecovery();
      const request = seeded.fixture.tables.assistant_requests.find(row => row.request_id === seeded.plan.executionRequestId)!;
      request.state = "generating";
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(404);
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
    }

    {
      const seeded = await seedStoredRecovery();
      seeded.fixture.tables.studio_sources[0].revoked_at = "2026-12-17T03:05:00.000Z";
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "PLAN_CONTEXT_CHANGED" });
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
    }
  });

  it("fails closed when recovery repeats settled work, omits lookups, or has no currently available remaining capability", async () => {
    const invalidReplies: Array<{ name: string; reply: unknown }> = [
      {
        name: "completed lookup",
        reply: {
          needs_plan: true,
          intent: "Repeat completed points check.",
          steps: [{ kind: "lookup", skillId: "get_my_points", title: "Check points", detail: "Reads points" }],
        },
      },
      {
        name: "skipped lookup",
        reply: {
          needs_plan: true,
          intent: "Repeat skipped briefs check.",
          steps: [{ kind: "lookup", skillId: "get_my_saved_briefs", title: "Review briefs", detail: "Reads briefs" }],
        },
      },
      {
        name: "creative only",
        reply: {
          needs_plan: true,
          intent: "Refresh the caption.",
          steps: [{ kind: "creative", title: "Refresh caption", detail: "Creative work" }],
        },
      },
    ];
    for (const variant of invalidReplies) {
      const planProvider = planner();
      planProvider.chat
        .mockResolvedValueOnce({ content: JSON.stringify(recoveryDraft), toolCalls: [] })
        .mockResolvedValueOnce({ content: JSON.stringify(variant.reply), toolCalls: [] });
      const seeded = await seedStoredRecovery({ planProvider });
      const rpcBefore = seeded.fixture.rpcCalls.length;
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status, variant.name).toBe(503);
      expect(await response.json(), variant.name).toMatchObject({ code: "PLAN_UNAVAILABLE" });
      expect(seeded.planProvider.chat, variant.name).toHaveBeenCalledOnce();
      expect(seeded.fixture.rpcCalls, variant.name).toHaveLength(rpcBefore);
      expect(seeded.executor.chat, variant.name).not.toHaveBeenCalled();
    }

    {
      const planProvider = planner();
      planProvider.chat
        .mockResolvedValueOnce({ content: JSON.stringify(recoveryDraft), toolCalls: [] })
        .mockResolvedValueOnce({ content: JSON.stringify({ needs_plan: false }), toolCalls: [] });
      const seeded = await seedStoredRecovery({ planProvider });
      const rpcBefore = seeded.fixture.rpcCalls.length;
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ plan: null, message: MESSAGE, instruction: "Keep it warm and practical." });
      expect(seeded.planProvider.chat).toHaveBeenCalledOnce();
      expect(seeded.fixture.rpcCalls).toHaveLength(rpcBefore);
      expect(seeded.executor.chat).not.toHaveBeenCalled();
    }

    {
      let connected = true;
      const connectedRuntime: AssistantRouteClients = {
        mcpRuntime: async () => connected ? {
          defs: [{
            type: "function" as const,
            function: { name: "mcp__fixture__lookup", description: "Read a connected item", parameters: { type: "object", properties: {} } },
          }],
          run: vi.fn(async () => "connected data"),
        } : null,
      };
      const connectedDraft = {
        needs_plan: true,
        intent: "Check points and a connected lookup.",
        steps: [
          { kind: "lookup", skillId: "get_my_points", title: "Check points", detail: "Reads points" },
          { kind: "lookup", skillId: "mcp__fixture__lookup", title: "Review connected item", detail: "Connected read-only skill" },
          { kind: "creative", title: "Draft a caption", detail: "Creative work in this reply" },
        ],
      };
      const planProvider = planner(connectedDraft);
      const seeded = await seedStoredRecovery({
        planProvider,
        planDraft: connectedDraft,
        clients: connectedRuntime,
        selected: ["step-1", "step-2", "step-3"],
      });
      connected = false;
      const response = await recover(seeded.app, seeded.recoveryRef);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ plan: null, message: MESSAGE, instruction: "Keep it warm and practical." });
      expect(seeded.planProvider.chat).not.toHaveBeenCalled();
      expect(seeded.executor.chat).not.toHaveBeenCalled();
    }
  });

  it("allows only one provider execution for concurrent identical confirmations", async () => {
    const fixture = setup();
    const planProvider = planner();
    let start!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { start = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const chat = vi.fn<AssistantProvider["chat"]>(async () => {
      start();
      await gate;
      return { content: "Creative-only answer.", toolCalls: [] };
    });
    const executor = { provider: { chat, embed: vi.fn() } as AssistantProvider, chat };
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);

    const first = confirm(app, plan, { selected_step_ids: ["step-2"] });
    await entered;
    const second = await confirm(app, plan, { selected_step_ids: ["step-2"] });
    expect(second.response.status).toBe(409);
    expect(second.body).toMatchObject({ code: "PLAN_REQUEST_MISMATCH" });
    release();
    const winner = await first;
    expect(winner.response.status).toBe(200);
    expect(winner.body.answer).toBe("Creative-only answer.");
    expect(chat).toHaveBeenCalledOnce();
    expect(fixture.tables.studio_commands).toHaveLength(1);
    expect(fixture.rpcCalls.filter(call => call.name === "save_assistant_turn")).toHaveLength(1);
  });

  it("lets a selected creative-only plan run with zero tools and marks the lookup skipped", async () => {
    const fixture = setup();
    const planProvider = planner();
    const executor = mockProvider([{ content: "Three caption directions.", toolCalls: [] }]);
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);
    const { response, body } = await confirm(app, plan, { selected_step_ids: ["step-2"] });
    expect(response.status).toBe(200);
    expect(executor.chat).toHaveBeenCalledOnce();
    expect(executor.chat.mock.calls[0][0].tools).toEqual([]);
    expect(fixture.reads.filter(read => read.table === "point_balances")).toHaveLength(0);
    expect(body.plan_results).toEqual([
      { stepId: "step-1", status: "skipped" },
      { stepId: "step-2", status: "completed" },
    ]);
    expect(body.tools_used).toBeUndefined();
  });

  it.each(["get_my_missions", "award_points", "propose_brief"])("denies an unselected or write tool request: %s", async attempted => {
    const fixture = setup();
    vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "true");
    const planProvider = planner();
    const executor = mockProvider([{ content: null, toolCalls: [toolCall(attempted)] }]);
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);
    const { response, body } = await confirm(app, plan);
    expect(response.status).toBe(200);
    expect(body.limitations).toContain("tool_request_denied");
    expect(body.tools_used).toBeUndefined();
    expect(executor.chat).toHaveBeenCalledOnce();
    expect(fixture.reads.filter(read => read.table === "point_balances")).toHaveLength(0);
    expect(fixture.reads.filter(read => read.table === "mission_submissions")).toHaveLength(0);
    expect(body.plan_results).toEqual([
      { stepId: "step-1", status: "blocked", note: "Stopped by the turn limit." },
      { stepId: "step-2", status: "blocked", note: "Stopped by the turn limit." },
    ]);
    expect((body.plan_receipt as { steps: Array<{ status: string }> }).steps.map(step => step.status)).toEqual(["blocked", "blocked"]);

    const replay = await confirm(app, plan);
    expect(replay.response.status).toBe(200);
    expect(replay.body.limitations).toEqual(["tool_request_denied"]);
    expect(replay.body.plan_results).toEqual(body.plan_results);
    expect(replay.body.plan_receipt).toEqual(body.plan_receipt);
    expect(replay.body.tools_used).toBeUndefined();
    expect(executor.chat).toHaveBeenCalledOnce();

    fixture.tables.studio_commands[0].result = { confirmed: true };
    const legacyReplay = await confirm(app, plan);
    expect(legacyReplay.response.status).toBe(200);
    expect(legacyReplay.body.answer).toBe(body.answer);
    expect(legacyReplay.body.plan_results).toBeUndefined();
    expect(executor.chat).toHaveBeenCalledOnce();

    fixture.tables.studio_commands[0].result = {
      confirmed: true,
      plan_results: [{ stepId: "step-1", status: "invented" }],
    };
    const malformedReplay = await confirm(app, plan);
    expect(malformedReplay.response.status).toBe(200);
    expect(malformedReplay.body.answer).toBe(body.answer);
    expect(malformedReplay.body.plan_results).toBeUndefined();
    expect(executor.chat).toHaveBeenCalledOnce();
  });

  it("rejects empty and unknown step selections before reserving or calling providers", async () => {
    const fixture = setup();
    const planProvider = planner();
    const executor = mockProvider();
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);
    const empty = await confirm(app, plan, { selected_step_ids: [] });
    expect(empty.response.status).toBe(400);
    expect(empty.body).toMatchObject({ code: "PLAN_SELECTION_EMPTY" });
    const unknown = await confirm(app, plan, { selected_step_ids: ["get_my_points"] });
    expect(unknown.response.status).toBe(400);
    expect(unknown.body).toMatchObject({ code: "PLAN_SELECTION_INVALID" });
    expect(executor.chat).not.toHaveBeenCalled();
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("rejects tampered tokens, tampered plan steps, expiry, cross-scope use, message drift and locale drift before any work", async () => {
    const fixture = setup();
    const planProvider = planner();
    const executor = mockProvider([
      { content: null, toolCalls: [toolCall("get_my_points")] },
      { content: "Should not run", toolCalls: [] },
    ]);
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, fixture);
    const token = String(plan!.token);

    const badSignature = { ...plan, token: token.slice(0, -1) + (token.endsWith("A") ? "B" : "A") };
    expect((await confirm(app, badSignature)).response.status).toBe(403);
    const badStep = structuredClone(plan);
    (badStep!.steps as Row[])[0].skillId = "get_my_missions";
    expect((await confirm(app, badStep)).response.status).toBe(403);
    const badExpiry = { ...plan, expiresAt: new Date(Date.parse(String(plan!.expiresAt)) + 1_000).toISOString() };
    expect((await confirm(app, badExpiry)).response.status).toBe(403);
    const badExecution = { ...plan, executionRequestId: crypto.randomUUID() };
    expect((await confirm(app, badExecution)).response.status).toBe(403);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(String(plan!.expiresAt)) + 1_000);
    const expired = await confirm(app, plan);
    expect(expired.response.status).toBe(403);
    expect(expired.body).toMatchObject({ code: "PLAN_UNAVAILABLE" });
    vi.useRealTimers();

    const otherCreatorApp = makeApp(executor.provider, planProvider.provider, { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspaceId: WORKSPACE });
    expect((await confirm(otherCreatorApp, plan)).response.status).toBe(403);
    const otherWorkspaceApp = makeApp(executor.provider, planProvider.provider, { userId: CREATOR, workspaceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    expect((await confirm(otherWorkspaceApp, plan)).response.status).toBe(403);

    expect((await confirm(app, plan, { message: MESSAGE + " edited" })).response.status).toBe(403);
    expect((await confirm(app, plan, { locale: "zh-HK" })).response.status).toBe(403);
    expect((await confirm(app, plan, { conversation_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" })).response.status).toBe(403);

    expect(executor.chat).not.toHaveBeenCalled();
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("rejects context drift before execution and discards a run if context changes mid-turn", async () => {
    const first = setup();
    const planProvider = planner();
    const executor = mockProvider();
    const app = makeApp(executor.provider, planProvider.provider);
    const { plan } = await propose(app, first);
    first.tables.missions[0].requirements = "CHANGED REQUIREMENT";
    const drifted = await confirm(app, plan);
    expect(drifted.response.status).toBe(409);
    expect(drifted.body).toMatchObject({ code: "PLAN_CONTEXT_CHANGED" });
    expect(executor.chat).not.toHaveBeenCalled();
    expect(first.rpc).not.toHaveBeenCalled();

    const second = setup();
    const midRunExecutor = mockProvider();
    midRunExecutor.chat
      .mockResolvedValueOnce({ content: null, toolCalls: [toolCall("get_my_points")] })
      .mockImplementationOnce(async () => {
        second.tables.missions[0].requirements = "CHANGED MID RUN";
        return { content: "Answer from changed context", toolCalls: [] };
      });
    const midRunApp = makeApp(midRunExecutor.provider, planProvider.provider);
    const proposed = await propose(midRunApp, second);
    const changedMidRun = await confirm(midRunApp, proposed.plan);
    expect(changedMidRun.response.status).toBe(409);
    expect(changedMidRun.body).toMatchObject({ code: "PLAN_CONTEXT_CHANGED", generation: "completed_discarded" });
    expect(second.rpcCalls.some(call => call.name === "save_assistant_turn")).toBe(false);
    expect(second.rpcCalls.some(call => call.name === "mark_assistant_request_unknown")).toBe(true);
  });

  it("keeps ordinary chat on the original automatic path", async () => {
    const fixture = setup();
    const planProvider = planner();
    const executor = mockProvider([{ content: "Ordinary reply", toolCalls: [] }]);
    const app = makeApp(executor.provider, planProvider.provider);
    const response = await post(app, "/chat", {
      message: "Ordinary question", client_request_id: CHAT_REQUEST, conversation_id: CONVERSATION, locale: "en",
    });
    expect(response.status).toBe(200);
    const body = await response.json() as Row;
    expect(body.answer).toBe("Ordinary reply");
    expect(body.plan_results).toBeUndefined();
    expect(planProvider.chat).not.toHaveBeenCalled();
    expect(executor.chat.mock.calls[0][0].tools?.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(STUDIO_TOOL_DEFS.map(tool => tool.function.name));
    expect(executor.chat.mock.calls[0][0].sessionId).toBe(CONVERSATION);
    expect(fixture.rpcCalls.map(call => call.name)).toEqual(["reserve_assistant_request", "claim_assistant_request", "save_assistant_turn"]);
  });

  it("uses the request id as the provider session when ordinary chat has no conversation", async () => {
    setup();
    const executor = mockProvider([{ content: "General reply", toolCalls: [] }]);
    const app = makeApp(executor.provider, planner().provider);
    const response = await post(app, "/chat", {
      message: "General question", client_request_id: CHAT_REQUEST, locale: "en",
    });
    expect(response.status).toBe(200);
    expect((await response.json() as Row).answer).toBe("General reply");
    expect(executor.chat.mock.calls[0][0].sessionId).toBe(CHAT_REQUEST);
  });

  it("keeps the conversation provider session on the streaming Studio endpoint", async () => {
    setup();
    const executor = mockProvider([{ content: "Streamed answer", toolCalls: [] }]);
    const app = makeApp(executor.provider, planner().provider);
    const response = await post(app, "/chat/stream", {
      message: "Streamed question", client_request_id: CHAT_REQUEST, conversation_id: CONVERSATION, locale: "en",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const stream = await response.text();
    expect(stream).toContain("event: done");
    expect(stream).toContain('"answer":"Streamed answer"');
    expect(executor.chat.mock.calls[0][0].sessionId).toBe(CONVERSATION);
  });
});
