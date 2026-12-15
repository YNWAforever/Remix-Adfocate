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

beforeEach(() => {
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
  ];
  state.commands = [
    { workspace_id: WORKSPACE, creator_id: ACTOR, request_id: REQUEST, action: "skill_plan_confirmation", result: receipt },
    { workspace_id: WORKSPACE, creator_id: "ffffffff-ffff-4fff-8fff-ffffffffffff", request_id: LEGACY_REQUEST, action: "skill_plan_confirmation", result: receipt },
    { workspace_id: WORKSPACE, creator_id: ACTOR, request_id: MALFORMED_REQUEST, action: "skill_plan_confirmation", result: { ...receipt, plan_results: [{ stepId: "step-1", status: "invented" }] } },
  ];
});
afterEach(() => vi.unstubAllEnvs());

describe("Studio thread persisted plan receipts", () => {
  it("attaches an owned, validated plan receipt without exposing request IDs", async () => {
    const response = await app.request(`/studio/threads/${THREAD}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { messages: Array<Row> };
    expect(body.messages).toHaveLength(4);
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
  });

  it("keeps the thread readable when receipt enrichment is unavailable", async () => {
    state.failCommands = true;
    const response = await app.request(`/studio/threads/${THREAD}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { messages: Array<Row> };
    expect(body.messages).toHaveLength(4);
    expect(body.messages.every(message => !message.plan)).toBe(true);
  });
});
