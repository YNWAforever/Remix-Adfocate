// @vitest-environment node
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code?: string; message: string } | null; count?: number };
const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../lib/supabase.js", () => ({ serviceClient: () => h.db, makeUserClient: () => h.db }));
vi.mock("../lib/brandAuth.js", () => ({
  requireBrand: () => async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => {
    c.set("brand", { workspaceId: id(1), email: "b@example.test", role: "member" });
    await next();
  },
  requireBrandMissionWrite: () => async (_c: unknown, next: () => Promise<void>) => next(),
  acceptBrandInvite: vi.fn(), confirmedBrandEmail: vi.fn(),
}));

import type { AdminEnv } from "../lib/staffAuth";
import { notifyCampaignStarted } from "../lib/notifyCampaignStarted";
import { assertStaffResource } from "../lib/staffWorkspace";
import { adminAcademyRoutes } from "../routes/adminAcademy";
import { createAdminActiveMissionRepository, createAdminActiveMissionRoutes, type AdminActiveMissionRepository } from "../routes/adminActiveMissions";
import { adminAssistantRoutes } from "../routes/adminAssistant";
import { adminCampaignRoutes } from "../routes/adminCampaigns";
import { adminContentRoutes } from "../routes/adminContent";
import { adminMissionRoutes } from "../routes/adminMissions";
import { adminOperatorCrmRoutes } from "../routes/adminOperatorCrm";
import { adminRadarRoutes } from "../routes/adminRadar";
import { adminStaffAccessRoutes } from "../routes/adminStaffAccess";
import { brandRoutes } from "../routes/brand";

function id(n: number) { return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`; }
const WS = id(1);
const range = (n: number, make: (i: number) => Row) => Array.from({ length: n }, (_, i) => make(i));

/** In-memory PostgREST stand-in with the limits that matter here: 1000 rows per response,
 *  `in` lists that overflow the URL, uuid columns, and primary/partial unique keys. */
function fakeDb(tables: Record<string, Row[]>, options: {
  fail?: string[];
  rpc?: (name: string, args: Row) => Result;
} = {}) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(row: Row) => boolean> = [];
    const orders: Array<[string, boolean]> = [];
    let error: Result["error"] = options.fail?.includes(table) ? { message: `${table} failed` } : null;
    let bounds: [number, number] = [0, Infinity];
    let head = false;
    let write: { insert?: Row; update?: Row } = {};
    const uuidColumn = (key: string, value: unknown) => {
      if ((key === "id" || key.endsWith("_id")) && typeof value === "string" && !/^[0-9a-f-]{36}$/.test(value)) {
        error = { code: "22P02", message: "invalid input syntax for type uuid" };
      }
    };
    const run = (): Result => {
      if (error) return { data: null, error };
      if (write.insert) {
        const row = write.insert;
        const clash = table === "campaign_missions" && rows.some((r) => r.mission_id === row.mission_id
          && (r.campaign_id === row.campaign_id || r.removed_at == null));
        if (clash) return { data: null, error: { code: "23505", message: "duplicate key" } };
        rows.push({ removed_at: null, ...row });
        return { data: [row], error: null };
      }
      let found = rows.filter((row) => filters.every((f) => f(row)));
      if (write.update) {
        for (const row of found) {
          if (table === "campaign_missions" && write.update.removed_at === null
            && rows.some((r) => r !== row && r.mission_id === row.mission_id && r.removed_at == null)) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          Object.assign(row, write.update);
        }
        return { data: found, error: null };
      }
      found = [...found].sort((a, b) => {
        for (const [key, ascending] of orders) {
          const [x, y] = [String(a[key] ?? ""), String(b[key] ?? "")];
          if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1);
        }
        return 0;
      });
      const count = found.length;
      return { data: head ? null : found.slice(bounds[0], Math.min(bounds[1] + 1, bounds[0] + 1000)), error: null, count };
    };
    const filter = (test: (row: Row) => boolean) => { filters.push(test); return q; };
    const single = async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : null }; };
    const q: Record<string, unknown> = {
      select: (_cols?: string, o?: { head?: boolean }) => { head = o?.head === true; return q; },
      insert: (row: Row) => { write = { insert: row }; return q; },
      update: (row: Row) => { write = { update: row }; return q; },
      eq: (k: string, v: unknown) => { uuidColumn(k, v); return filter((r) => k.split(".").reduce<unknown>((value, key) => (value as Row)[key], r) === v); },
      neq: (k: string, v: unknown) => filter((r) => r[k] !== v),
      is: (k: string, v: unknown) => filter((r) => (r[k] ?? null) === v),
      not: (k: string, _op: string, v: unknown) => filter((r) => (r[k] ?? null) !== v),
      gte: (k: string, v: string) => filter((r) => String(r[k]) >= v),
      lte: (k: string, v: string) => filter((r) => String(r[k]) <= v),
      lt: (k: string, v: string) => filter((r) => String(r[k]) < v),
      in: (k: string, v: unknown[]) => {
        if (v.length > 250) error = { message: "URI too long" };
        const set = new Set(v);
        return filter((r) => set.has(r[k]));
      },
      order: (k: string, o?: { ascending?: boolean }) => { orders.push([k, o?.ascending !== false]); return q; },
      range: (a: number, b: number) => { bounds = [a, b]; return q; },
      limit: (n: number) => { bounds = [0, n - 1]; return q; },
      maybeSingle: single,
      single,
      then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(yes, no),
    };
    return q;
  };
  return {
    from,
    rpc: async (name: string, args: Row) => options.rpc?.(name, args) ?? { data: null, error: null },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://signed.test" }, error: null }) }) },
  };
}
type Client = Parameters<typeof createAdminActiveMissionRepository>[0];

const staffApp = (routes: Hono<AdminEnv>) => new Hono<AdminEnv>()
  .use("*", async (c, next) => {
    c.set("staff", { userId: id(2), email: "owner@example.test", active: true });
    c.set("authorizedWorkspace", { workspaceId: WS, workspaceSlug: "demo", userId: id(2) });
    await next();
  })
  .route("/", routes);
const asStaff = (routes: unknown) => staffApp(routes as Hono<AdminEnv>);
const send = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });

describe("campaign missions", () => {
  const attach = (body: unknown) => asStaff(adminCampaignRoutes).request(`/campaigns/${id(10)}/missions`, send("POST", body));
  const setup = (links: Row[]) => {
    const tables = { campaigns: [{ id: id(10), workspace_id: WS, status: "active" }], campaign_missions: links };
    h.db = fakeDb(tables);
    return tables;
  };

  it("re-attaches a detached mission and keeps when it was first added", async () => {
    const tables = setup([{ campaign_id: id(10), mission_id: id(20), workspace_id: WS, added_at: "2026-06-01", removed_at: "2026-06-05" }]);
    expect((await attach({ mission_id: id(20) })).status).toBe(201);
    expect(tables.campaign_missions).toEqual([
      { campaign_id: id(10), mission_id: id(20), workspace_id: WS, added_at: "2026-06-01", removed_at: null },
    ]);
  });
  it.each([
    ["approved while detached", { reviewed_at: "2026-06-06" }, 409],
    ["approved before detaching", { reviewed_at: "2026-06-04" }, 201],
    ["not approved", { reviewed_at: "2026-06-06", status: "rejected" }, 201],
    ["submitted before the campaign", { reviewed_at: "2026-06-06", submitted_at: "2026-05-20" }, 201],
    ["for another mission", { reviewed_at: "2026-06-06", mission_id: id(22) }, 201],
  ])("only re-attaches when no counted approval was missed: %s", async (_name, submission, status) => {
    const link = { campaign_id: id(10), mission_id: id(20), workspace_id: WS, added_at: "2026-06-01", removed_at: "2026-06-05" };
    const tables = {
      campaigns: [{ id: id(10), workspace_id: WS, status: "active", starts_at: "2026-06-01", ends_at: "2026-07-01" }],
      campaign_missions: [link],
      mission_submissions: [{ id: id(40), mission_id: id(20), status: "approved", submitted_at: "2026-06-03", ...submission }],
    };
    h.db = fakeDb(tables);
    expect((await attach({ mission_id: id(20) })).status).toBe(status);
    expect(tables.campaign_missions[0].removed_at).toBe(status === 409 ? "2026-06-05" : null);
  });
  it("reports a failed approval check without re-attaching", async () => {
    const link = { campaign_id: id(10), mission_id: id(20), workspace_id: WS, added_at: "2026-06-01", removed_at: "2026-06-05" };
    h.db = fakeDb({ campaigns: [{ id: id(10), workspace_id: WS, status: "active" }], campaign_missions: [link] }, { fail: ["mission_submissions"] });
    expect((await attach({ mission_id: id(20) })).status).toBe(500);
    expect(link.removed_at).toBe("2026-06-05");
  });
  it("still attaches a new mission and rejects one that is active elsewhere", async () => {
    const tables = setup([
      { campaign_id: id(11), mission_id: id(21), added_at: "2026-06-01", removed_at: null },
      { campaign_id: id(10), mission_id: id(21), added_at: "2026-05-01", removed_at: "2026-05-02" },
    ]);
    expect((await attach({ mission_id: id(20) })).status).toBe(201);
    expect((await attach({ mission_id: id(21) })).status).toBe(409);
    expect(tables.campaign_missions[1].removed_at).toBe("2026-05-02");
  });
  it.each([null, {}, { mission_id: 3 }])("returns a validation error for %j", async (body) => {
    setup([]);
    const response = await attach(body);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "validation", fields: { mission_id: expect.any(String) } });
  });
});

describe("campaign leaderboard", () => {
  const ranked = range(300, (i) => ({ creator_id: id(1000 + i), approved: 1, rank: i + 1 }));
  const load = (options: { fail?: string[] } = {}) => {
    h.db = fakeDb({ creators: ranked.map((r, i) => ({ id: r.creator_id, display_name: `Creator ${i}` })) },
      { ...options, rpc: () => ({ data: ranked, error: null }) });
    return asStaff(adminCampaignRoutes).request(`/campaigns/${id(10)}/leaderboard`);
  };
  it("names every creator on a long leaderboard", async () => {
    expect(JSON.stringify(await (await load()).json())).toContain("Creator 299");
  });
  it("reports a failed profile read", async () => {
    expect((await load({ fail: ["creators"] })).status).toBe(500);
  });
});

describe("campaign participant count", () => {
  it("reports a failed count instead of treating the campaign as unjoined", async () => {
    const open = async (method: string, body?: unknown) => {
      h.db = fakeDb({ campaigns: [{ id: id(10), workspace_id: WS, status: "draft", goal_target: 3 }] }, { fail: ["campaign_participants"] });
      return (await asStaff(adminCampaignRoutes).request(`/campaigns/${id(10)}`, body ? send(method, body) : { method })).status;
    };
    expect(await open("GET")).toBe(500);
    expect(await open("PATCH", { goal_target: 1 })).toBe(500);
  });
});

describe("mission duplicate", () => {
  const template = {
    id: id(31), title: "Reel", platform: "instagram", position: 0, required: true, draft_due_offset_hours: 24,
    publication_instructions: "Publish it", publication_window_hours: 48, required_disclosures: ["#ad"],
    expected_account: null, proof_evidence_policy: { screenshots: 1 },
    requirements: [{ id: id(32), category: "compliance", text: "Disclose", required: true, position: 0 }],
  };
  const source = {
    id: id(30), workspace_id: WS, slug: "launch", title: "Launch", mission_type: "ugc", status: "active", points_reward: 100,
    creator_workflow_mode: "active_workspace", fulfillment_required: true, revision_limit: 5, review_sla_hours: 12,
    revision_response_hours: 36, deliverable_templates: [template],
  };
  const duplicate = async (rpc: (name: string, args: Row) => Result, body: unknown = {}, row: Row = source) => {
    h.db = fakeDb({ missions: [row] }, { rpc });
    return asStaff(adminMissionRoutes).request(`/missions/${id(30)}/duplicate`, send("POST", body));
  };
  const saved = (args: Row): Result => ({ data: { id: id(40), ...(args.p_mission as Row), ...(args.p_policy as Row), deliverable_templates: args.p_templates }, error: null });

  it.each([{}, null])("copies the workflow policy, templates and requirements without their ids (body %j)", async (body) => {
    const calls: Array<[string, Row]> = [];
    const response = await duplicate((name, args) => { calls.push([name, args]); return saved(args); }, body);
    expect(response.status).toBe(201);
    expect(calls).toHaveLength(1);
    const [name, args] = calls[0];
    expect(name).toBe("author_mission_workflow");
    expect(args.p_mission_id).toBeNull();
    expect(args.p_mission).toMatchObject({ workspace_id: WS, title: "Launch", points_reward: 100, status: "draft" });
    expect((args.p_mission as Row).slug).not.toBe("launch");
    expect(args.p_policy).toEqual({
      creator_workflow_mode: "active_workspace", fulfillment_required: true, revision_limit: 5, review_sla_hours: 12, revision_response_hours: 36,
    });
    const [copy] = args.p_templates as Array<typeof template>;
    // The RPC looks at whether the key exists, so an undefined id would not do.
    expect(copy).not.toHaveProperty("id");
    expect(copy.requirements[0]).not.toHaveProperty("id");
    expect({ ...copy, id: template.id, requirements: [{ ...copy.requirements[0], id: template.requirements[0].id }] }).toEqual(template);
    expect(await response.json()).toMatchObject({ mission: { creator_workflow_mode: "active_workspace", deliverable_templates: [{ title: "Reel" }] } });
  });
  it("retries once on a slug clash, then reports it", async () => {
    const clash: Result = { data: null, error: { code: "23505", message: "duplicate key" } };
    let calls = 0;
    expect((await duplicate((_n, args) => (calls++ === 0 ? clash : saved(args)))).status).toBe(201);
    expect(calls).toBe(2);
    expect((await duplicate(() => clash)).status).toBe(422);
  });
  it("names the invalid field when the source workflow is incomplete", async () => {
    const response = await duplicate((_n, args) => saved(args), {}, { ...source, deliverable_templates: [] });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { deliverable_templates: expect.any(String) } });
  });
});

describe("active mission proof reviews past the row cap", () => {
  const attempt = id(50), item = id(51), workflow = id(52), submission = id(53);
  const tables = () => ({
    brand_users: [{ user_id: id(2), active: true, workspace_id: WS, workspaces: { id: WS, slug: "demo", reward_processing_window_days: null } }],
    mission_workflows: [{ id: workflow, workspace_id: WS, mission_submission_id: submission }],
    mission_submissions: [{ id: submission, workspace_id: WS, mission_id: id(54), creators: { display_name: "Amy" }, missions: { title: "Launch" } }],
    mission_work_items: [{ id: item, workspace_id: WS, mission_workflow_id: workflow, title: "Reel", state: "proof_under_review", position: 0, current_proof_attempt_id: attempt }],
    mission_publication_proof_attempts: [{ id: attempt, workspace_id: WS, mission_work_item_id: item, attempt_number: 1 }],
    mission_publication_proof_reviews: [
      ...range(1000, (i) => ({ id: id(5000 + i), workspace_id: WS, mission_publication_proof_attempt_id: id(9000 + i), review_number: 1 })),
      { id: id(60), workspace_id: WS, mission_publication_proof_attempt_id: attempt, review_number: 1, reviewer_id: id(2), creator_response_deadline: "2026-12-30" },
    ],
  });
  const repository = (data: Record<string, Row[]>) => createAdminActiveMissionRepository(fakeDb(data) as unknown as Client);
  const scope = { workspaceSlug: "demo", operatorId: id(2) };

  it("finds the review for the queue", async () => {
    const { items } = await repository(tables()).listQueue(scope);
    expect(items).toEqual([expect.objectContaining({ proofReviewerId: id(2), creatorResponseDeadline: "2026-12-30" })]);
  });
  it("finds the review for the detail", async () => {
    const detail = await repository(tables()).getDetail({ ...scope, workflowId: workflow, signedUrlTtlSeconds: 60 });
    expect(detail).toMatchObject({ proofReviews: [{ id: id(60), attemptId: attempt }] });
  });
  it("lists a queue longer than one response", async () => {
    const data = tables();
    data.mission_work_items = range(1200, (i) => ({ ...tables().mission_work_items[0], id: id(20_000 + i), current_proof_attempt_id: id(30_000 + i), mission_workflow_id: id(40_000 + i) })) as typeof data.mission_work_items;
    data.mission_workflows = range(1200, (i) => ({ ...tables().mission_workflows[0], id: id(40_000 + i), mission_submission_id: id(50_000 + i) })) as typeof data.mission_workflows;
    data.mission_submissions = range(1200, (i) => ({ ...tables().mission_submissions[0], id: id(50_000 + i) })) as typeof data.mission_submissions;
    expect((await repository(data).listQueue(scope)).items).toHaveLength(1200);
  });
});

describe("brand reward edits", () => {
  const put = (status: string, patch: unknown) => {
    h.db = fakeDb({ missions: [{ id: id(30), workspace_id: WS, slug: "launch", title: "Launch", mission_type: "ugc", status, filled: 0, quota: 10,
      points_reward: 100, cash_reward: 25, cpm_rate: null, cpm_budget_pool: null }] });
    return new Hono().route("/", brandRoutes).request(`/missions/${id(30)}`, send("PUT", patch));
  };
  it("explains that rewards are locked once published", async () => {
    const response = await put("active", { points_reward: 200, cash_reward: null, cpm_rate: 1, cpm_budget_pool: 5 });
    expect(response.status).toBe(422);
    const { fields } = await response.json() as { fields: Row };
    expect(Object.keys(fields).sort()).toEqual(["cash_reward", "cpm_budget_pool", "cpm_rate", "points_reward"]);
  });
  it("accepts unchanged rewards on a live mission and changed ones on a draft", async () => {
    expect((await put("active", { title: "New", points_reward: 100, cash_reward: 25, cpm_rate: null })).status).toBe(200);
    expect((await put("draft", { points_reward: 200 })).status).toBe(200);
  });
  it("treats a null body as an empty edit", async () => {
    expect((await put("draft", null)).status).toBe(200);
  });
});

describe("campaign-started notice", () => {
  const seed = (options: { fail?: string[] } = {}) => {
    const rpc = vi.fn<(name: string, args: Row) => Result>(() => ({ data: null, error: null }));
    h.db = fakeDb({
      campaigns: [{ id: id(10), workspace_id: WS }],
      campaign_missions: [{ campaign_id: id(10), removed_at: null, missions: { id: id(20), slug: "m", title: "M", category: "food", mission_type: "ugc", required_level: "L0", points_reward: 1, cash_reward: null, deadline: null, quota: 10, filled: 0 } }],
      creators: range(1500, (i) => ({ id: id(1000 + i), workspace_id: WS, status: "active", level: "L6", categories: ["food"] })),
    }, { ...options, rpc });
    return rpc;
  };
  it("reaches creators past the first 1000", async () => {
    const rpc = seed();
    expect(await notifyCampaignStarted(id(10))).toEqual({ matched: 1500 });
    expect(new Set(rpc.mock.calls[0][1].p_creator_ids as string[]).size).toBe(1500);
  });
  it("does not report a failed read as nobody matched", async () => {
    seed({ fail: ["creators"] });
    expect(await notifyCampaignStarted(id(10))).toBeNull();
  });
});

describe("radar past the row cap", () => {
  const recent = new Date(Date.now() - 86_400_000).toISOString();
  it("does not list a participating creator as unactivated, and counts every idle creator", async () => {
    const old = new Date(Date.now() - 60 * 86_400_000).toISOString();
    h.db = fakeDb({
      creators: [{ id: id(3), workspace_id: WS, display_name: "Joined", phone: null, created_at: recent }],
      mission_submissions: [
        ...range(1200, (i) => ({ id: id(1000 + i), creator_id: id(3000 + i), workspace_id: WS, status: "approved", created_at: old, submitted_at: old, reviewed_at: old, creators: { display_name: "Idle", phone: null } })),
        { id: id(9999), creator_id: id(3), workspace_id: WS, status: "joined", created_at: recent, creators: { display_name: "Joined", phone: null } },
      ],
    });
    const response = await asStaff(adminRadarRoutes).request(`/radar?workspace=${WS}`);
    expect(response.status).toBe(200);
    const { radar } = await response.json() as { radar: Record<string, { total: number }> };
    expect(radar.newUnactivated.total).toBe(0);
    expect(radar.atRisk.total).toBe(1200);
  });
});

describe("assistant reliability past the row cap", () => {
  it("counts every request and proposal, and still finds an older unknown one", async () => {
    const at = (ms: number) => new Date(Date.now() - ms).toISOString();
    const older = at(20 * 86_400_000);
    h.db = fakeDb({
      assistant_requests: [
        ...range(1500, (i) => ({ workspace_id: WS, request_id: id(1000 + i), creator_id: id(3), context_version: "v1", state: "saved", created_at: at(60_000 + i) })),
        { workspace_id: WS, request_id: id(4), creator_id: id(3), context_version: "v1", state: "unknown", created_at: older },
      ],
      assistant_proposal_audit: range(1100, (i) => ({ id: id(1000 + i), workspace_id: WS, outcome: "executed", created_at: at(60_000 + i) })),
    });
    const body = await (await asStaff(adminAssistantRoutes).request("/reliability")).json() as { requests: Record<string, Row>; proposals: Record<string, Row> } & Row;
    expect(body.requests["24h"]).toMatchObject({ total: 1500, saved: 1500 });
    expect(body.requests["7d"]).toMatchObject({ total: 1500, unknown: 0 });
    expect(body.proposals["7d"]).toMatchObject({ total: 1100, executed: 1100 });
    expect(body.last_unknown_at).toBe(older);
    expect(body.recent_unknown).toEqual([{ request_id: id(4), created_at: older }]);
  });
});

describe("malformed input", () => {
  it("treats a malformed resource id as not found, and other read errors as unavailable", async () => {
    const scope = { workspaceId: WS, workspaceSlug: "demo", userId: id(2) };
    const check = (db: unknown, value: string) => assertStaffResource(db as Client, scope, "missions", value);
    await expect(check(fakeDb({}), "summer-launch")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    await expect(check(fakeDb({}, { fail: ["missions"] }), id(5))).rejects.toMatchObject({ status: 503 });
  });

  it.each([["GET", ""], ["PUT", ""], ["DELETE", ""], ["POST", "/publish"], ["POST", "/close"]])(
    "treats a malformed brand mission id as not found: %s %s", async (method, suffix) => {
      h.db = fakeDb({ missions: [] });
      const response = await new Hono().route("/", brandRoutes).request(`/missions/summer-launch${suffix}`, method === "GET" ? {} : send(method, {}));
      expect(response.status).toBe(404);
    });

  const seed = () => {
    const row = { id: id(30), workspace_id: WS, status: "draft", slug: "s", title: "T", mission_type: "ugc", updated_at: "2026-01-01T00:00:00Z", quota: 10, points_reward: 0 };
    h.db = fakeDb({ campaigns: [{ ...row }], missions: [{ ...row }], academy_content: [{ ...row }], content_items: [{ ...row }] },
      { rpc: () => ({ data: row, error: null }) });
  };
  it.each([
    ["PATCH", `/campaigns/${id(30)}`, adminCampaignRoutes, 200],
    ["PATCH", `/missions/${id(30)}`, adminMissionRoutes, 200],
    ["PATCH", `/academy/${id(30)}`, adminAcademyRoutes, 200],
    ["PATCH", `/content/${id(30)}`, adminContentRoutes, 200],
    ["POST", `/content/${id(30)}/schedule`, adminContentRoutes, 422],
    ["PUT", `/staff-access/${id(30)}`, adminStaffAccessRoutes, 422],
    ["POST", `/creators/${id(30)}/review`, adminOperatorCrmRoutes, 400],
    ["POST", `/creators/${id(30)}/notes`, adminOperatorCrmRoutes, 400],
    ["POST", `/missions/${id(30)}/shortlist`, adminOperatorCrmRoutes, 400],
    ["PATCH", `/missions/${id(30)}/shortlist/${id(3)}`, adminOperatorCrmRoutes, 400],
  ])("handles a null body like an empty one: %s %s", async (method, path, routes, status) => {
    for (const body of [{}, null]) {
      seed();
      expect((await asStaff(routes).request(path, send(method, body))).status).toBe(status);
    }
  });
  it("returns a validation error for a null active-mission command", async () => {
    const app = new Hono().route("/", createAdminActiveMissionRoutes({} as AdminActiveMissionRepository, () => ({ userId: id(2), email: "op@example.test" })) as unknown as Hono);
    const response = await app.request(`/${id(52)}/work-items/${id(51)}/start-review`, {
      ...send("POST", null), headers: { "Content-Type": "application/json", "X-Workspace-Slug": "demo" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
