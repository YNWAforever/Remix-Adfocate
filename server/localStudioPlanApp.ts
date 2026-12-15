import { createHash } from "node:crypto";
import { Hono, type MiddlewareHandler } from "hono";
import type { Env } from "./app.js";
import { assistantRoutes } from "./routes/assistant.js";
import type { AssistantProvider } from "./lib/assistant/chat.js";
import { UUID } from "./lib/assistant/requestPolicy.js";
import { loadStudioContext } from "./lib/studio/assistantContext.js";
import {
  createEvaluationExecutor,
  createEvaluationPlanner,
  LOCAL_EVALUATION_CREATOR,
  LOCAL_EVALUATION_WORKSPACE,
} from "./lib/assistant/skillPlanEvaluation.js";

type Row = Record<string, unknown>;
type Filter = [key: string, op: "eq" | "is" | "in", value: unknown];
type RequestRecord = {
  payloadHash: string;
  conversation: string | null;
  message: string;
  locale: string;
  contextVersion: string;
  state: "reserved" | "generating" | "saved" | "unknown";
  result?: Row;
};

const LOCAL_TIME = "2026-12-15T02:00:00.000Z";
const LOCAL_CREATOR = LOCAL_EVALUATION_CREATOR;
const LOCAL_WORKSPACE = LOCAL_EVALUATION_WORKSPACE;
const LOCAL_MISSION_ID = "55555555-5555-4555-8555-555555555555";
const SAVED_THREAD_A = "66666666-6666-4666-8666-666666666666";
const SAVED_THREAD_B = "77777777-7777-4777-8777-777777777777";
const SAVED_CONVERSATION_A = "88888888-8888-4888-8888-888888888888";
const SAVED_CONVERSATION_B = "99999999-9999-4999-8999-999999999999";

export type LocalStudioPlanAppOptions = {
  planner?: AssistantProvider;
  executor?: AssistantProvider;
};

function derivedUuid(namespace: string, value: string): string {
  const hex = createHash("sha256").update(`${namespace}:${value}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function localThreadId(conversationId: string): string {
  return derivedUuid("local-thread", conversationId);
}

function localSourceId(conversationId: string): string {
  return derivedUuid("local-source", conversationId);
}

function getPath(row: Row, key: string): unknown {
  if (!key.includes(".")) return row[key];
  let current: unknown = row;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Row)[part];
  }
  return current;
}

function matchesFilter(row: Row, [key, op, expected]: Filter): boolean {
  const value = getPath(row, key);
  if (op === "eq") return value === expected;
  if (op === "is") return expected === null ? value === null || value === undefined : value === expected;
  return Array.isArray(expected) && expected.includes(value);
}

export function createLocalStudioPlanApp(options: LocalStudioPlanAppOptions = {}) {
  const planner = options.planner ?? createEvaluationPlanner();
  const executor = options.executor ?? createEvaluationExecutor();
  const requests = new Map<string, RequestRecord>();
  const planBindings = new Map<string, Row>();
  const savedTurns: Row[] = [];
  const seenConversations = new Set<string>();
  const conversationByThreadId = new Map<string, string>();

  const ensureConversation = (conversationId: string) => {
    seenConversations.add(conversationId);
    conversationByThreadId.set(localThreadId(conversationId), conversationId);
  };

  const conversationThreadRow = (conversationId: string): Row => ({
    id: localThreadId(conversationId),
    conversation_id: conversationId,
    creator_id: LOCAL_CREATOR,
    workspace_id: LOCAL_WORKSPACE,
    title: "Local coffee brief",
    topic: "creation",
    mission_id: null,
    brand_id: null,
    revision: 0,
    initial_prompt: "Weekend café",
    created_at: LOCAL_TIME,
  });

  const conversationSourceRow = (conversationId: string): Row => ({
    id: localSourceId(conversationId),
    thread_id: localThreadId(conversationId),
    workspace_id: LOCAL_WORKSPACE,
    creator_id: LOCAL_CREATOR,
    title: "Local example note",
    content: "LOCAL EXAMPLE ONLY: plan the first pour and one calm detail.",
    kind: "manual",
    shareable: false,
    question: "What should a local example caption show?",
    platform: "local-example",
    region: "HK",
    language: "zh-Hant",
    observed_at: LOCAL_TIME,
    status: "unverified",
    revoked_at: null,
    created_at: LOCAL_TIME,
  });

  const savedThreads: Row[] = [
    {
      id: SAVED_THREAD_A, conversation_id: SAVED_CONVERSATION_A, creator_id: LOCAL_CREATOR, workspace_id: LOCAL_WORKSPACE,
      title: "Weekend café brief", topic: "creation", mission_id: null, brand_id: null, revision: 0, created_at: LOCAL_TIME,
    },
    {
      id: SAVED_THREAD_B, conversation_id: SAVED_CONVERSATION_B, creator_id: LOCAL_CREATOR, workspace_id: LOCAL_WORKSPACE,
      title: "Opening reel notes", topic: "creation", mission_id: null, brand_id: null, revision: 0, created_at: LOCAL_TIME,
    },
  ];

  const savedBriefs: Row[] = [
    {
      thread_id: SAVED_THREAD_A, version: 2, created_at: "2026-12-15T01:00:00.000Z",
      sections: [{ id: "local-section-1", text: "Local example: first pour.", sourceIds: [] }],
      studio_threads: { brand_id: null },
    },
    {
      thread_id: SAVED_THREAD_B, version: 1, created_at: "2026-12-14T01:00:00.000Z",
      sections: [{ id: "local-section-2", text: "Local example: opening moment.", sourceIds: [] }],
      studio_threads: { brand_id: null },
    },
  ];

  const missionRow: Row = {
    id: LOCAL_MISSION_ID,
    workspace_id: LOCAL_WORKSPACE,
    slug: "weekend-coffee",
    title: "Weekend café visit",
    mission_type: "ugc",
    description: "Local example mission only.",
    platforms: ["instagram"],
    deliverables: ["30-second reel"],
    deadline: "2026-12-31T12:00:00.000Z",
    requirements: "Local example requirements only.",
    points_reward: 400,
    status: "active",
  };

  const submissionRow: Row = {
    status: "joined",
    points_awarded: 0,
    submitted_at: null,
    missions: { slug: "weekend-coffee", title: "Weekend café visit", mission_type: "ugc", deadline: "2026-12-31T12:00:00.000Z" },
  };

  const rowsFor = (table: string, filters: readonly Filter[]): Row[] => {
    if (table === "studio_threads") {
      const conversationFilter = filters.find(([key, op]) => key === "conversation_id" && op === "eq")?.[2];
      if (typeof conversationFilter === "string" && UUID.test(conversationFilter)) ensureConversation(conversationFilter);
      const idFilter = filters.find(([key, op]) => key === "id" && op === "eq")?.[2];
      if (typeof idFilter === "string") {
        const conversationId = conversationByThreadId.get(idFilter);
        if (conversationId) ensureConversation(conversationId);
      }
      return [...savedThreads, ...[...seenConversations].map(conversationThreadRow)];
    }
    if (table === "studio_sources") return [...seenConversations].map(conversationSourceRow);
    if (table === "studio_briefs") return savedBriefs;
    if (table === "assistant_requests") return savedTurns;
    if (table === "studio_commands") return [...planBindings.values()];
    if (table === "missions") return [missionRow];
    if (table === "mission_submissions") return [submissionRow];
    if (table === "point_balances") return [{ balance: 200, available_to: null }];
    if (table === "earnings_balances") return [{ available: 0 }];
    if (table === "mcp_servers") return [];
    if (table === "mcp_call_audit") return [];
    return [];
  };

  const from = (table: string) => {
    const filters: Filter[] = [];
    let single = false;
    let updateValues: Row | null = null;
    const query: Record<string, unknown> = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters.push([key, "eq", value]); return query; },
      is: (key: string, value: unknown) => { filters.push([key, "is", value]); return query; },
      in: (key: string, value: unknown) => { filters.push([key, "in", value]); return query; },
      order: () => query,
      limit: () => query,
      maybeSingle: () => { single = true; return query; },
      insert: (value: Row | Row[]) => {
        if (table !== "studio_commands") return Promise.resolve({ data: null, error: null });
        const records = Array.isArray(value) ? value : [value];
        for (const record of records) {
          const key = `${String(record.workspace_id)}:${String(record.creator_id)}:${String(record.request_id)}`;
          if (planBindings.has(key)) return Promise.resolve({ data: null, error: { code: "23505", message: "IDEMPOTENCY_CONFLICT" } });
        }
        for (const record of records) {
          const key = `${String(record.workspace_id)}:${String(record.creator_id)}:${String(record.request_id)}`;
          planBindings.set(key, record);
        }
        return Promise.resolve({ data: null, error: null });
      },
      upsert: () => Promise.resolve({ data: null, error: null }),
      update: (value: Row) => { updateValues = value; return query; },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        const rows = rowsFor(table, filters).filter(row => filters.every(filter => matchesFilter(row, filter)));
        if (updateValues) {
          for (const row of rows) Object.assign(row, updateValues);
          return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
        }
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
      },
    };
    return query;
  };

  const rpc = async (name: string, args: Row) => {
    if (name === "reserve_assistant_request") {
      const requestId = String(args.p_request);
      const conversation = typeof args.p_conversation === "string" ? args.p_conversation : null;
      const payloadHash = JSON.stringify({
        message: args.p_message, locale: args.p_locale, conversation, context: args.p_context_version,
      });
      const existing = requests.get(requestId);
      if (existing) {
        if (existing.payloadHash !== payloadHash) return { data: null, error: { message: "IDEMPOTENCY_CONFLICT" } };
        if (existing.state === "saved" && existing.result) return { data: { action: "replay", result: existing.result }, error: null };
        if (existing.state === "reserved") return { data: { action: "reserved", request_id: requestId }, error: null };
        return { data: { action: "wait", request_id: requestId, persistence: "unknown" }, error: null };
      }
      requests.set(requestId, {
        payloadHash,
        conversation,
        message: String(args.p_message ?? ""),
        locale: String(args.p_locale ?? ""),
        contextVersion: String(args.p_context_version ?? ""),
        state: "reserved",
      });
      return { data: { action: "reserved", request_id: requestId }, error: null };
    }
    if (name === "claim_assistant_request") {
      const record = requests.get(String(args.p_request));
      if (!record || record.state !== "reserved") return { data: false, error: null };
      record.state = "generating";
      return { data: true, error: null };
    }
    if (name === "save_assistant_turn") {
      const requestId = String(args.p_request);
      const record = requests.get(requestId);
      if (!record) return { data: null, error: { message: "not_found" } };
      if (record.state === "saved" && record.result) {
        if (record.result.answer !== args.p_answer) return { data: null, error: { message: "IDEMPOTENCY_CONFLICT" } };
        return { data: record.result, error: null };
      }
      const answer = String(args.p_answer ?? "");
      const citations = Array.isArray(args.p_citations) ? args.p_citations : [];
      const result = { answer, citations, persistence: "saved", conversation_id: record.conversation, request_id: requestId };
      record.state = "saved";
      record.result = result;
      if (record.conversation) {
        savedTurns.push({
          creator_id: LOCAL_CREATOR,
          workspace_id: LOCAL_WORKSPACE,
          conversation_id: record.conversation,
          state: "saved",
          message: record.message,
          locale: record.locale,
          context_version: record.contextVersion,
          result: { answer },
        });
      }
      return { data: result, error: null };
    }
    if (name === "mark_assistant_request_unknown") {
      const record = requests.get(String(args.p_request));
      if (record && record.state !== "saved") record.state = "unknown";
      return { data: null, error: null };
    }
    if (name === "resolve_studio_request_context") return { data: null, error: { message: "IDEMPOTENCY_CONFLICT" } };
    return { data: null, error: { message: "NOT_IMPLEMENTED" } };
  };

  const client = { from, rpc } as unknown as never;
  const app = new Hono<Env>().basePath("/api");
  const localIdentity: MiddlewareHandler<Env> = async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.set("jwt", "local-plan-harness");
    c.set("userId", LOCAL_CREATOR);
    c.set("workspaceId", LOCAL_WORKSPACE);
    await next();
  };
  app.use("/assistant/*", localIdentity);
  app.use("/studio/*", localIdentity);
  app.get("/studio/threads/:id/context-version", async c => {
    const requestedThread = c.req.param("id");
    if (!UUID.test(requestedThread)) return c.json({ code: "not_found" }, 404);
    const headerConversation = c.req.header("x-local-plan-conversation") ?? "";
    const mapped = conversationByThreadId.get(requestedThread);
    const saved = savedThreads.find(thread => thread.id === requestedThread)?.conversation_id;
    const known = typeof mapped === "string" ? mapped : typeof saved === "string" ? saved : null;
    if (known && headerConversation && headerConversation !== known) return c.json({ code: "not_found" }, 404);
    const conversationId = known ?? headerConversation;
    if (!UUID.test(conversationId)) return c.json({ code: "not_found" }, 404);
    const studio = await loadStudioContext(client, client, LOCAL_CREATOR, LOCAL_WORKSPACE, conversationId);
    if (!studio) return c.json({ code: "not_found" }, 404);
    return c.json({ thread_id: studio.threadId, context_version: studio.contextVersion });
  });
  app.get("/assistant/plans/context", async c => {
    const conversationId = c.req.query("conversation_id") ?? "";
    if (!UUID.test(conversationId)) return c.json({ code: "bad_request", error: "Use a valid conversation_id" }, 400);
    const studio = await loadStudioContext(client, client, LOCAL_CREATOR, LOCAL_WORKSPACE, conversationId);
    if (!studio) return c.json({ code: "not_found", error: "Conversation not found" }, 404);
    return c.json({ thread_id: studio.threadId, context_version: studio.contextVersion });
  });
  app.route("/assistant", assistantRoutes(executor, planner, {
    makeUserClient: () => client,
    serviceClient: () => client,
    mcpRuntime: async () => null,
  }));
  return app;
}
