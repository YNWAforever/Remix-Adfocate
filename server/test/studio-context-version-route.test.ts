// @vitest-environment node
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../app.js";

type Row = Record<string, unknown>;
type Read = { table: string; user: boolean; filters: Array<[string, unknown]> };
const state = vi.hoisted(() => ({
  thread: null as Row | null,
  sources: [] as Row[],
  mission: null as Row | null,
  failSources: false,
  reads: [] as Read[],
}));

vi.mock("../lib/supabase", () => {
  const client = (user: boolean) => ({
    from: (table: string) => {
      const read: Read = { table, user, filters: [] };
      state.reads.push(read);
      let single = false;
      const query: Record<string, unknown> = {
        select: () => query,
        eq: (key: string, value: unknown) => { read.filters.push([key, value]); return query; },
        is: (key: string, value: unknown) => { read.filters.push([key, value]); return query; },
        order: () => query,
        limit: () => query,
        maybeSingle: () => { single = true; return query; },
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
          if (state.failSources && table === "studio_sources") {
            return Promise.resolve({ data: null, error: { code: "42501", message: "source permission denied" } }).then(resolve, reject);
          }
          const sourceRows = table === "studio_threads" ? (state.thread ? [state.thread] : [])
            : table === "studio_sources" ? state.sources
            : table === "missions" ? (state.mission ? [state.mission] : [])
            : [];
          const rows = sourceRows.filter((row: Row) => read.filters.every(([key, value]) => row[key] === value));
          return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  });
  return { serviceClient: () => client(false), makeUserClient: () => client(true) };
});

import { studioRoutes } from "../routes/studio.js";

const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const THREAD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CONVERSATION = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const MISSION = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SOURCE_ONE = "11111111-1111-4111-8111-111111111111";
const SOURCE_TWO = "22222222-2222-4222-8222-222222222222";

const app = new Hono<Env>()
  .use("*", async (c, next) => { c.set("jwt", "test-jwt"); c.set("userId", ACTOR); c.set("workspaceId", WORKSPACE); await next(); })
  .route("/studio", studioRoutes);

function source(id: string, overrides: Row = {}): Row {
  return {
    id, thread_id: THREAD, workspace_id: WORKSPACE, creator_id: ACTOR,
    title: "Private source", content: "PRIVATE SOURCE CONTENT", kind: "manual", shareable: false,
    question: "Question", platform: "manual", region: "HK", language: "zh-Hant", observed_at: "2026-12-15T00:00:00.000Z",
    revoked_at: null, status: "unverified", created_at: "2026-12-15T00:00:00.000Z", ...overrides,
  };
}

beforeEach(() => {
  vi.stubEnv("STUDIO_THREADS", "true");
  state.failSources = false;
  state.reads = [];
  state.thread = {
    id: THREAD, workspace_id: WORKSPACE, creator_id: ACTOR, title: "Coffee brief", topic: "creation",
    conversation_id: CONVERSATION, mission_id: MISSION, brand_id: null, revision: 0, created_at: "2026-12-15T00:00:00.000Z",
  };
  state.sources = [source(SOURCE_ONE)];
  state.mission = { id: MISSION, workspace_id: WORKSPACE, title: "Local mission", description: "Private description", platforms: ["instagram"], deliverables: ["caption"], deadline: null, requirements: "Private requirement", dos: [], donts: [], key_messages: [] };
});
afterEach(() => vi.unstubAllEnvs());

describe("Studio context-version route", () => {
  it("returns the server-computed hash without exposing private source or mission text", async () => {
    const response = await app.request(`/studio/threads/${THREAD}/context-version`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json() as { thread_id: string; context_version: string };
    expect(body.thread_id).toBe(THREAD);
    expect(body.context_version).toMatch(/^studio:[a-f0-9]{64}$/);
    const text = JSON.stringify(body);
    expect(text).not.toContain("PRIVATE SOURCE CONTENT");
    expect(text).not.toContain("Private description");
    expect(text).not.toContain("Private requirement");
    expect(state.reads.some(read => read.table === "missions" && read.user)).toBe(true);
    expect(state.reads.find(read => read.table === "missions")?.filters).toEqual(expect.arrayContaining([
      ["id", MISSION], ["workspace_id", WORKSPACE],
    ]));
  });

  it("stays stable for the same context and changes when Studio sources change", async () => {
    const first = await (await app.request(`/studio/threads/${THREAD}/context-version`)).json() as { context_version: string };
    const same = await (await app.request(`/studio/threads/${THREAD}/context-version`)).json() as { context_version: string };
    expect(same.context_version).toBe(first.context_version);
    state.sources = [source(SOURCE_ONE), source(SOURCE_TWO)];
    const added = await (await app.request(`/studio/threads/${THREAD}/context-version`)).json() as { context_version: string };
    expect(added.context_version).not.toBe(first.context_version);
    state.sources = [source(SOURCE_ONE), source(SOURCE_TWO, { revoked_at: "2026-12-15T01:00:00.000Z" })];
    const revoked = await (await app.request(`/studio/threads/${THREAD}/context-version`)).json() as { context_version: string };
    expect(revoked.context_version).not.toBe(added.context_version);
  });

  it("rejects invalid, missing, foreign, disabled and unavailable contexts", async () => {
    expect((await app.request("/studio/threads/not-a-uuid/context-version")).status).toBe(404);
    expect(state.reads).toHaveLength(0);

    state.thread = { ...state.thread!, creator_id: "ffffffff-ffff-4fff-8fff-ffffffffffff" };
    expect((await app.request(`/studio/threads/${THREAD}/context-version`)).status).toBe(404);

    state.thread = null;
    expect((await app.request(`/studio/threads/${THREAD}/context-version`)).status).toBe(404);

    state.thread = { id: THREAD, conversation_id: CONVERSATION, creator_id: ACTOR, workspace_id: WORKSPACE };
    vi.stubEnv("STUDIO_THREADS", "false");
    expect((await app.request(`/studio/threads/${THREAD}/context-version`)).status).toBe(404);
    vi.stubEnv("STUDIO_THREADS", "true");

    state.failSources = true;
    const unavailable = await app.request(`/studio/threads/${THREAD}/context-version`);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ code: "studio_context_unavailable" });
  });
});
