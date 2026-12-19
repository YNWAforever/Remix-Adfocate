// @vitest-environment node
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../app.js";

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;
const state = vi.hoisted(() => ({
  thread: null as Row | null,
  messages: [] as Row[],
  commands: [] as Row[],
  failCommands: false,
}));

vi.mock("../lib/supabase", () => {
  const from = (table: string) => {
    const filters: Filter[] = [];
    let single = false;
    const query: Record<string, unknown> = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
      is: (key: string, value: unknown) => { filters.push(row => value === null ? row[key] == null : row[key] === value); return query; },
      in: (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return query; },
      order: () => query,
      limit: () => query,
      maybeSingle: () => { single = true; return query; },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        if (table === "studio_commands" && state.failCommands) {
          return Promise.resolve({ data: null, error: { code: "P0001", message: "receipt lookup failed" } }).then(resolve, reject);
        }
        const source = table === "studio_threads" ? (state.thread ? [state.thread] : [])
          : table === "assistant_messages" ? state.messages
          : table === "studio_commands" ? state.commands : [];
        const rows = source.filter(row => filters.every(filter => filter(row)));
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  const client = { from };
  return { serviceClient: () => client, makeUserClient: () => client };
});

import { studioRoutes } from "../routes/studio.js";

const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const THREAD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CONVERSATION = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const REQUEST = "11111111-1111-4111-8111-111111111111";
const LEGACY_REQUEST = "22222222-2222-4222-8222-222222222222";
const MALFORMED_REQUEST = "33333333-3333-4333-8333-333333333333";
const ELIGIBLE_REQUEST = "44444444-4444-4444-8444-444444444444";
const MALFORMED_RECOVERY_REQUEST = "55555555-5555-4555-8555-555555555555";
const RECOVERY_REF = "66666666-6666-4666-8666-666666666666";

const app = new Hono<Env>()
  .use("*", async (c, next) => { c.set("jwt", "test-jwt"); c.set("userId", ACTOR); c.set("workspaceId", WORKSPACE); await next(); })
  .route("/studio", studioRoutes);

const receipt = {
  confirmed: true,
  plan: {
    intent: "Check your points, then draft a caption.",
    locale: "en",
    steps: [
      { id: "step-1", title: "Check your points", detail: "Reads your balance", kind: "lookup" },
      { id: "step-2", title: "Draft a caption", detail: "Creative work", kind: "creative" },
    ],
  },
  plan_results: [
    { stepId: "step-1", status: "completed" },
    { stepId: "step-2", status: "unavailable", note: "No usable draft was returned." },
  ],
  tools_used: ["get_my_points"],
};
const eligibleReceipt = {
  confirmed: true,
  plan: {
    intent: "Check your points and saved briefs.",
    locale: "en",
    steps: [
      { id: "step-1", title: "Check your points", detail: "Reads your balance", kind: "lookup" },
      { id: "step-2", title: "Review saved briefs", detail: "Reads saved briefs", kind: "lookup" },
    ],
  },
  plan_results: [
    { stepId: "step-1", status: "completed" },
    { stepId: "step-2", status: "unavailable", note: "No usable result." },
  ],
  recovery_ref: RECOVERY_REF,
  recovery: {
    version: 1,
    ref: RECOVERY_REF,
    creatorId: ACTOR,
    workspaceId: WORKSPACE,
    threadId: THREAD,
    conversationId: CONVERSATION,
    originalRequestId: ELIGIBLE_REQUEST,
    contextVersion: "studio:eligible-context",
    locale: "en",
    expiresAt: "2026-12-17T06:00:00.000Z",
    lookupSkills: [
      { stepId: "step-1", skillId: "get_my_points" },
      { stepId: "step-2", skillId: "get_my_saved_briefs" },
    ],
  },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-17T03:00:00.000Z");
  vi.stubEnv("STUDIO_THREADS", "true");
  state.failCommands = false;
  state.thread = {
    id: THREAD, creator_id: ACTOR, workspace_id: WORKSPACE, conversation_id: CONVERSATION,
    title: "Coffee brief", topic: "creation", mission_id: null, brand_id: null, revision: 0,
    created_at: "2026-12-15T00:00:00.000Z",
  };
  state.messages = [
    { id: "u1", conversation_id: CONVERSATION, role: "user", content: "Check my points and draft a caption.", created_at: "2026-12-15T01:00:00.000Z", request_id: REQUEST },
    { id: "a1", conversation_id: CONVERSATION, role: "assistant", content: "You have 120 points.", created_at: "2026-12-15T01:00:01.000Z", request_id: REQUEST },
    { id: "a2", conversation_id: CONVERSATION, role: "assistant", content: "Legacy answer without a plan.", created_at: "2026-12-15T02:00:00.000Z", request_id: LEGACY_REQUEST },
    { id: "a3", conversation_id: CONVERSATION, role: "assistant", content: "Answer with malformed receipt.", created_at: "2026-12-15T03:00:00.000Z", request_id: MALFORMED_REQUEST },
    { id: "a4", conversation_id: CONVERSATION, role: "assistant", content: "Eligible saved plan.", created_at: "2026-12-15T04:00:00.000Z", request_id: ELIGIBLE_REQUEST },
    { id: "a5", conversation_id: CONVERSATION, role: "assistant", content: "Malformed recovery.", created_at: "2026-12-15T05:00:00.000Z", request_id: MALFORMED_RECOVERY_REQUEST },
  ];
  state.commands = [
    { workspace_id: WORKSPACE, creator_id: ACTOR, request_id: REQUEST, action: "skill_plan_confirmation", result: receipt },
    { workspace_id: WORKSPACE, creator_id: "ffffffff-ffff-4fff-8fff-ffffffffffff", request_id: LEGACY_REQUEST, action: "skill_plan_confirmation", result: receipt },
    { workspace_id: WORKSPACE, creator_id: ACTOR, request_id: MALFORMED_REQUEST, action: "skill_plan_confirmation", result: { ...receipt, plan_results: [{ stepId: "step-1", status: "invented" }] } },
    { workspace_id: WORKSPACE, creator_id: ACTOR, request_id: ELIGIBLE_REQUEST, action: "skill_plan_confirmation", result: eligibleReceipt },
    {
      workspace_id: WORKSPACE, creator_id: ACTOR, request_id: MALFORMED_RECOVERY_REQUEST, action: "skill_plan_confirmation",
      result: { ...eligibleReceipt, recovery: { ...eligibleReceipt.recovery, lookupSkills: [{ stepId: "step-1", skillId: "" }] } },
    },
  ];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Studio thread persisted plan receipts", () => {
  it("attaches an owned, validated plan receipt without exposing request IDs", async () => {
    const response = await app.request(`/studio/threads/${THREAD}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { messages: Array<Row> };
    expect(body.messages).toHaveLength(6);
    for (const message of body.messages) expect(message).not.toHaveProperty("request_id");
    const byId = new Map(body.messages.map(message => [String(message.id), message]));
    expect(byId.get("a1")?.plan).toEqual({
      intent: "Check your points, then draft a caption.",
      locale: "en",
      steps: [
        { id: "step-1", title: "Check your points", detail: "Reads your balance", kind: "lookup", status: "completed" },
        { id: "step-2", title: "Draft a caption", detail: "Creative work", kind: "creative", status: "unavailable", note: "No usable draft was returned." },
      ],
    });
    expect(byId.get("u1")).not.toHaveProperty("plan");
    expect(byId.get("a2")).not.toHaveProperty("plan");
    expect(byId.get("a3")).not.toHaveProperty("plan");
    const visible = byId.get("a4")?.plan as Row;
    expect(visible).toMatchObject({ recoveryRef: RECOVERY_REF });
    expect(JSON.stringify(visible)).not.toMatch(/get_my_points|get_my_saved_briefs|eligible-context|originalRequestId/);
    expect((byId.get("a5")?.plan as Row).recoveryRef).toBeUndefined();
  });

  it("keeps the thread readable when receipt enrichment is unavailable", async () => {
    state.failCommands = true;
    const response = await app.request(`/studio/threads/${THREAD}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { messages: Array<Row> };
    expect(body.messages).toHaveLength(6);
    expect(body.messages.every(message => !message.plan)).toBe(true);
  });
});
