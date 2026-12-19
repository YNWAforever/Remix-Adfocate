// @vitest-environment node
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { Env } from "../app.js";
import {
  createCampaignPlanPreviewRuntime,
  parseCampaignPlanPreviewActors,
  type CampaignPlanPreviewRuntime,
} from "../lib/studio/campaignPlanPreview.js";
import { createStudioCampaignPlanPreviewRoutes } from "../routes/studioCampaignPlanPreview.js";

const WORKSPACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THREAD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const version1 = "campaign:creator-studio:1111111111111111";
const steps = [
  { id: "caption", text: "Draft the caption", done: false },
  { id: "shot-list", text: "Create the shot list", done: false },
];
const threadRow = {
  id: THREAD,
  workspace_id: WORKSPACE,
  creator_id: ACTOR,
  title: "Weekend plan",
  initial_prompt: null,
  topic: "creation",
  mission_id: null,
  conversation_id: "conversation-1",
  revision: 0,
  created_at: "2026-12-18T00:00:00Z",
  brand_id: "brand-1",
};
const planRow = {
  id: "plan-1",
  workspace_id: WORKSPACE,
  creator_id: ACTOR,
  thread_id: THREAD,
  brand_id: "brand-1",
  campaign_id: "campaign-1",
  campaign_version: version1,
  campaign_title: "Weekend brunch",
  revision: 2,
  steps,
  updated_at: "2026-12-18T00:00:00Z",
};
const rpcPlan = {
  id: "plan-1",
  threadId: THREAD,
  brandId: "brand-1",
  campaignId: "campaign-1",
  campaignVersion: version1,
  campaignTitle: "Weekend brunch",
  revision: 2,
  steps,
  updatedAt: "2026-12-18T00:00:00Z",
};

function fakeClient(options: {
  thread?: Record<string, unknown> | null;
  planRow?: Record<string, unknown> | null;
  rpc?: ReturnType<typeof vi.fn>;
} = {}) {
  const rows: Record<string, Array<Record<string, unknown>>> = {
    studio_threads: options.thread ? [options.thread] : [],
    studio_campaign_plans: options.planRow ? [options.planRow] : [],
    studio_campaign_plan_dismissals: [],
    studio_campaign_plan_links: [],
  };
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = (column: string, value: unknown) => {
      filters.push([column, value]);
      return builder;
    };
    builder.order = () => builder;
    builder.limit = () => builder;
    const matching = () => (rows[table] ?? []).filter(row => filters.every(([column, value]) => row[column] === value));
    builder.maybeSingle = async () => ({ data: matching()[0] ?? null, error: null });
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: matching(), error: null }).then(resolve, reject);
    return builder;
  };
  const rpc = options.rpc ?? vi.fn(async () => ({ data: null, error: null }));
  return { client: { from, rpc } as unknown as CampaignPlanPreviewRuntime["client"], rpc };
}

function admittableRpc() {
  return vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === "save_studio_campaign_plan") {
      return { data: {
        id: typeof args.p_plan === "string" ? args.p_plan : "plan-1",
        threadId: args.p_thread,
        brandId: args.p_brand,
        campaignId: args.p_campaign,
        campaignVersion: args.p_campaign_version,
        campaignTitle: args.p_campaign_title,
        revision: (args.p_revision as number) + 1,
        steps: (args.p_payload as { steps: unknown[] }).steps,
        updatedAt: "2026-12-18T00:00:00Z",
      }, error: null };
    }
    if (name === "set_studio_campaign_plan_step") {
      return { data: {
        ...rpcPlan,
        revision: (args.p_revision as number) + 1,
        steps: rpcPlan.steps.map(step => step.id === args.p_step ? { ...step, done: Boolean(args.p_done) } : step),
      }, error: null };
    }
    if (name === "remove_studio_campaign_plan") return { data: { removed: true }, error: null };
    if (name === "dismiss_studio_campaign_plan") return { data: { dismissed: true, campaignVersion: args.p_campaign_version }, error: null };
    if (name === "restore_studio_campaign_plan_dismissal") return { data: { dismissed: false, campaignVersion: args.p_campaign_version }, error: null };
    if (name === "link_studio_campaign_plan_step") return { data: { planId: args.p_plan, planRevision: args.p_revision, stepId: args.p_step }, error: null };
    if (name === "clear_studio_campaign_plan_step_link") return { data: { cleared: true }, error: null };
    return { data: null, error: { message: "unknown_rpc" } };
  });
}

function routeApp(runtime: ReturnType<typeof createCampaignPlanPreviewRuntime> | null) {
  return new Hono<Env>()
    .use("*", async (c, next) => {
      c.set("userId", ACTOR);
      c.set("workspaceId", WORKSPACE);
      c.set("jwt", "test");
      await next();
    })
    .route("/studio", createStudioCampaignPlanPreviewRoutes(runtime));
}

it("parses exact preview actor pairs and stays closed outside an explicit preview injection", () => {
  expect(parseCampaignPlanPreviewActors(`${WORKSPACE}:${ACTOR}`)?.size).toBe(1);
  expect(parseCampaignPlanPreviewActors("")).toBeNull();
  expect(parseCampaignPlanPreviewActors(`${WORKSPACE}:${ACTOR},bad`)).toBeNull();
  expect(parseCampaignPlanPreviewActors(`${WORKSPACE}:${ACTOR},${WORKSPACE}:${ACTOR}`)).toBeNull();
  const client = fakeClient().client;
  const base = {
    VERCEL_ENV: "preview",
    STUDIO_CAMPAIGN_PLAN_PREVIEW: "true",
    STUDIO_CAMPAIGN_PLAN_PREVIEW_ACTORS: `${WORKSPACE}:${ACTOR}`,
  } as NodeJS.ProcessEnv;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(createCampaignPlanPreviewRuntime({ ...base, VERCEL_ENV: "production" }, client)).toBeNull();
  expect(createCampaignPlanPreviewRuntime({ ...base, VERCEL_ENV: undefined }, client)).toBeNull();
  expect(createCampaignPlanPreviewRuntime({ ...base, STUDIO_CAMPAIGN_PLAN_PREVIEW: "false" }, client)).toBeNull();
  expect(createCampaignPlanPreviewRuntime(base)).toBeNull();
  expect(createCampaignPlanPreviewRuntime({ ...base, STUDIO_CAMPAIGN_PLAN_PREVIEW_ACTORS: "*" }, client)).toBeNull();
  expect(warn).toHaveBeenCalledWith("[campaign-plan-preview] disabled: actors_invalid");
  expect(warn).toHaveBeenCalledWith("[campaign-plan-preview] disabled: client_not_configured");
  warn.mockRestore();

  const runtime = createCampaignPlanPreviewRuntime(base, client);
  expect(runtime).not.toBeNull();
  expect(runtime?.allows(WORKSPACE.toUpperCase(), ACTOR.toUpperCase())).toBe(true);
  expect(runtime?.allows(WORKSPACE, OTHER)).toBe(false);
});

it("keeps the preview routes unavailable without an admitted runtime", async () => {
  const missing = await routeApp(null).request(`/studio/campaign-plan-preview/threads/${THREAD}`);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ code: "campaign_plan_preview_disabled" });
  const denied = await routeApp({ client: fakeClient().client, allows: () => false })
    .request(`/studio/campaign-plan-preview/threads/${THREAD}`);
  expect(denied.status).toBe(404);
  expect(await denied.json()).toEqual({ code: "campaign_plan_preview_disabled" });
});

it("reads the owned thread's plan state through the host-injected client", async () => {
  const fake = fakeClient({ thread: threadRow, planRow });
  const runtime = { client: fake.client, allows: () => true };
  const response = await routeApp(runtime).request(`/studio/campaign-plan-preview/threads/${THREAD}`);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    plan: {
      id: "plan-1", threadId: THREAD, brandId: "brand-1", campaignId: "campaign-1", campaignVersion: version1,
      campaignTitle: "Weekend brunch", revision: 2, steps, updatedAt: "2026-12-18T00:00:00.000Z",
    },
    dismissedVersions: [],
    linkedStep: null,
  });

  const foreign = fakeClient({ thread: { ...threadRow, creator_id: OTHER } });
  const foreignResponse = await routeApp({ client: foreign.client, allows: () => true })
    .request(`/studio/campaign-plan-preview/threads/${THREAD}`);
  expect(foreignResponse.status).toBe(404);
  expect(await foreignResponse.json()).toEqual({ code: "NOT_FOUND" });
});

it("maps every preview command while deriving actor and brand server-side", async () => {
  const rpc = admittableRpc();
  const fake = fakeClient({ thread: threadRow, rpc });
  const runtime = { client: fake.client, allows: () => true };
  const app = routeApp(runtime);
  const post = (body: Record<string, unknown>) => app.request(`/studio/campaign-plan-preview/threads/${THREAD}/commands`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });

  const saved = await post({
    action: "save_plan",
    requestId: crypto.randomUUID(),
    expectedPlanId: "plan-1",
    expectedRevision: 1,
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
    draft: { steps },
    brandId: "attacker-brand",
    workspaceId: "attacker-workspace",
    creatorId: "attacker-creator",
  });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ id: "plan-1", brandId: "brand-1", threadId: THREAD, revision: 2 });
  expect(rpc).toHaveBeenNthCalledWith(1, "save_studio_campaign_plan", expect.objectContaining({
    p_workspace: WORKSPACE, p_creator: ACTOR, p_brand: "brand-1", p_thread: THREAD,
    p_plan: "plan-1", p_revision: 1, p_campaign: "campaign-1", p_campaign_version: version1,
  }));

  const toggled = await post({
    action: "toggle_step", requestId: crypto.randomUUID(), expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption", done: true,
  });
  expect(toggled.status).toBe(200);
  expect(await toggled.json()).toMatchObject({ revision: 3, steps: [{ id: "caption", done: true }, { id: "shot-list", done: false }] });
  expect(rpc).toHaveBeenNthCalledWith(2, "set_studio_campaign_plan_step", expect.objectContaining({
    p_brand: "brand-1", p_thread: THREAD, p_plan: "plan-1", p_revision: 2, p_step: "caption", p_done: true,
  }));

  const removed = await post({ action: "remove_plan", requestId: crypto.randomUUID(), expectedPlanId: "plan-1", expectedRevision: 3 });
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ removed: true });

  const dismissed = await post({ action: "dismiss_offer", campaignVersion: version1 });
  expect(dismissed.status).toBe(200);
  expect(await dismissed.json()).toEqual({ dismissed: true, campaignVersion: version1 });
  const restored = await post({ action: "restore_offer", campaignVersion: version1 });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toEqual({ dismissed: false, campaignVersion: version1 });

  const linked = await post({ action: "link_step", planId: "plan-1", planRevision: 2, stepId: "caption" });
  expect(linked.status).toBe(200);
  expect(await linked.json()).toEqual({ planId: "plan-1", planRevision: 2, stepId: "caption" });
  const cleared = await post({ action: "clear_link" });
  expect(cleared.status).toBe(200);
  expect(await cleared.json()).toEqual({ cleared: true });
  expect(rpc).toHaveBeenNthCalledWith(7, "clear_studio_campaign_plan_step_link", {
    p_workspace: WORKSPACE, p_creator: ACTOR, p_thread: THREAD,
  });
});

it("rejects malformed preview commands before any plan RPC", async () => {
  const rpc = vi.fn();
  const fake = fakeClient({ thread: threadRow, rpc });
  const app = routeApp({ client: fake.client, allows: () => true });
  const post = (body: Record<string, unknown>) => app.request(`/studio/campaign-plan-preview/threads/${THREAD}/commands`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const validSave = {
    action: "save_plan", requestId: crypto.randomUUID(), expectedPlanId: "plan-1", expectedRevision: 1,
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" }, draft: { steps },
  };
  for (const body of [
    { ...validSave, requestId: "not-a-uuid" },
    { ...validSave, requestId: undefined },
    { ...validSave, reference: null },
    { action: "toggle_step", requestId: crypto.randomUUID(), expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption", done: "true" },
    { action: "toggle_step", requestId: crypto.randomUUID(), expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption" },
    { action: "link_step", planId: "plan-1", planRevision: 2.5, stepId: "caption" },
    { action: "unknown" },
  ]) {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "INVALID_CAMPAIGN_PLAN" });
  }
  const badThread = await app.request("/studio/campaign-plan-preview/threads/not-a-uuid");
  expect(badThread.status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it("maps missing plan storage and RPC conflicts to explicit preview errors", async () => {
  const conflict = fakeClient({
    thread: threadRow,
    rpc: vi.fn(async () => ({ data: null, error: { message: "STALE_CAMPAIGN_PLAN" } })),
  });
  const conflictResponse = await routeApp({ client: conflict.client, allows: () => true })
    .request(`/studio/campaign-plan-preview/threads/${THREAD}/commands`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "clear_link" }),
    });
  expect(conflictResponse.status).toBe(409);
  expect(await conflictResponse.json()).toEqual({ code: "STALE_CAMPAIGN_PLAN" });

  const missing = fakeClient({
    thread: threadRow,
    rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "missing function" } })),
  });
  const missingResponse = await routeApp({ client: missing.client, allows: () => true })
    .request(`/studio/campaign-plan-preview/threads/${THREAD}/commands`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "clear_link" }),
    });
  expect(missingResponse.status).toBe(503);
  expect(await missingResponse.json()).toEqual({ code: "CAMPAIGN_PLAN_UNAVAILABLE" });
});
