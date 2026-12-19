// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import {
  clearStudioCampaignPlanStepLink,
  dismissStudioCampaignPlanOffer,
  linkStudioCampaignPlanStep,
  readStudioCampaignPlanState,
  removeStudioCampaignPlan,
  restoreStudioCampaignPlanOffer,
  saveStudioCampaignPlan,
  setStudioCampaignPlanStep,
  StudioCampaignPlanPersistenceError,
} from "./campaignPlanPersistence.js";

const actor = { workspaceId: "workspace-1", creatorId: "creator-1" };
const version1 = "campaign:creator-studio:1111111111111111";
const steps = [
  { id: "caption", text: "Draft the caption", done: false },
  { id: "shot-list", text: "Create the shot list", done: false },
];
const planRow = {
  id: "plan-1",
  thread_id: "thread-1",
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
  threadId: "thread-1",
  brandId: "brand-1",
  campaignId: "campaign-1",
  campaignVersion: version1,
  campaignTitle: "Weekend brunch",
  revision: 2,
  steps,
  updatedAt: "2026-12-18T00:00:00Z",
};

type FakeReadOptions = {
  plan?: unknown;
  dismissals?: unknown;
  link?: unknown;
  planError?: { code?: string; message?: string } | null;
};

function fakeReadClient(options: FakeReadOptions = {}) {
  const filters: Record<string, Array<[string, unknown]>> = {};
  const calls: string[] = [];
  const client = {
    from: (table: string) => {
      calls.push(table);
      filters[table] = [];
      const builder: Record<string, unknown> = {};
      builder.select = vi.fn(() => builder);
      builder.eq = vi.fn((column: string, value: unknown) => {
        filters[table]!.push([column, value]);
        return builder;
      });
      builder.order = vi.fn(() => builder);
      builder.limit = vi.fn(() => builder);
      builder.maybeSingle = vi.fn(async () => ({
        data: table === "studio_campaign_plans" ? (options.plan ?? null) : (options.link ?? null),
        error: table === "studio_campaign_plans" ? (options.planError ?? null) : null,
      }));
      builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: options.dismissals ?? [], error: null }).then(resolve, reject);
      return builder;
    },
  };
  return { client: client as unknown as Pick<SupabaseClient, "from">, filters, calls };
}

it("reads the scoped plan, dismissals and link and maps them into the preview contract", async () => {
  const { client, filters, calls } = fakeReadClient({
    plan: planRow,
    dismissals: [{ campaign_version: version1 }],
    link: { plan_id: "plan-1", plan_revision: 2, step_id: "caption" },
  });
  const state = await readStudioCampaignPlanState(client, actor, { brandId: "brand-1", threadId: "thread-1" });
  expect(state).toEqual({
    plan: {
      id: "plan-1",
      threadId: "thread-1",
      brandId: "brand-1",
      campaignId: "campaign-1",
      campaignVersion: version1,
      campaignTitle: "Weekend brunch",
      revision: 2,
      steps,
      updatedAt: "2026-12-18T00:00:00.000Z",
    },
    dismissedVersions: [version1],
    linkedStep: { planId: "plan-1", planRevision: 2, stepId: "caption" },
  });
  expect(calls).toEqual(["studio_campaign_plans", "studio_campaign_plan_dismissals", "studio_campaign_plan_links"]);
  expect(filters.studio_campaign_plans).toEqual([
    ["workspace_id", "workspace-1"], ["creator_id", "creator-1"], ["thread_id", "thread-1"], ["brand_id", "brand-1"],
  ]);
  expect(filters.studio_campaign_plan_dismissals).toEqual([
    ["workspace_id", "workspace-1"], ["creator_id", "creator-1"], ["thread_id", "thread-1"],
  ]);
  expect(filters.studio_campaign_plan_links).toEqual([
    ["workspace_id", "workspace-1"], ["creator_id", "creator-1"], ["thread_id", "thread-1"],
  ]);
});

it("returns an empty state and maps the personal space to the trusted creator id", async () => {
  const empty = fakeReadClient();
  await expect(readStudioCampaignPlanState(empty.client, actor, { brandId: "brand-1", threadId: "thread-1" }))
    .resolves.toEqual({ plan: null, dismissedVersions: [], linkedStep: null });
  const personal = fakeReadClient({ plan: { ...planRow, brand_id: actor.creatorId }, link: null });
  const state = await readStudioCampaignPlanState(personal.client, actor, { brandId: null, threadId: "thread-1" });
  expect(state.plan?.brandId).toBe(actor.creatorId);
  expect(personal.filters.studio_campaign_plans).toContainEqual(["brand_id", actor.creatorId]);
});

it("fails closed for unmigrated or malformed read data", async () => {
  const missing = fakeReadClient({ planError: { code: "PGRST205", message: "missing" } });
  await expect(readStudioCampaignPlanState(missing.client, actor, { brandId: "brand-1", threadId: "thread-1" }))
    .rejects.toMatchObject({ code: "CAMPAIGN_PLAN_UNAVAILABLE", status: 503 });
  const malformed = fakeReadClient({ plan: { ...planRow, steps: [{ id: "caption", text: "x", done: "no" }] } });
  await expect(readStudioCampaignPlanState(malformed.client, actor, { brandId: "brand-1", threadId: "thread-1" }))
    .rejects.toBeInstanceOf(StudioCampaignPlanPersistenceError);
  const badDismissal = fakeReadClient({ plan: null, dismissals: [{ campaign_version: "not-a-version" }] });
  await expect(readStudioCampaignPlanState(badDismissal.client, actor, { brandId: "brand-1", threadId: "thread-1" }))
    .rejects.toMatchObject({ status: 503 });
  const badLink = fakeReadClient({ plan: null, link: { plan_id: "plan-1", plan_revision: 0, step_id: "caption" } });
  await expect(readStudioCampaignPlanState(badLink.client, actor, { brandId: "brand-1", threadId: "thread-1" }))
    .rejects.toMatchObject({ status: 503 });
});

it("normalizes and maps a revision-safe plan save and its replay", async () => {
  const rpc = vi.fn(async () => ({ data: rpcPlan, error: null }));
  const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
  const saved = await saveStudioCampaignPlan(client, actor, {
    brandId: "brand-1",
    threadId: "thread-1",
    expectedPlanId: "plan-1",
    expectedRevision: 1,
    requestId: "request-save",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "  Weekend   brunch " },
    draft: { steps: [{ id: " caption ", text: "  Draft   the caption ", done: false }, { id: "shot-list", text: "Create the shot list", done: false }] },
  });
  expect(saved).toMatchObject({ id: "plan-1", brandId: "brand-1", campaignTitle: "Weekend brunch", revision: 2 });
  expect(saved.steps).toEqual(steps);
  expect(rpc).toHaveBeenCalledWith("save_studio_campaign_plan", {
    p_workspace: "workspace-1",
    p_creator: "creator-1",
    p_brand: "brand-1",
    p_thread: "thread-1",
    p_plan: "plan-1",
    p_revision: 1,
    p_request: "request-save",
    p_campaign: "campaign-1",
    p_campaign_version: version1,
    p_campaign_title: "Weekend brunch",
    p_payload: { steps },
  });

  const createRpc = vi.fn(async () => ({ data: { ...rpcPlan, brandId: actor.creatorId, revision: 1 }, error: null }));
  const created = await saveStudioCampaignPlan({ rpc: createRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    brandId: null,
    threadId: "thread-1",
    expectedPlanId: null,
    expectedRevision: 0,
    requestId: "request-create",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
    draft: { steps },
  });
  expect(created.revision).toBe(1);
  expect(createRpc).toHaveBeenCalledWith("save_studio_campaign_plan", expect.objectContaining({
    p_brand: actor.creatorId, p_plan: null, p_revision: 0,
  }));
});

it("rejects malformed save responses and invalid inputs before calling the RPC", async () => {
  const input = {
    brandId: "brand-1",
    threadId: "thread-1",
    expectedPlanId: "plan-1",
    expectedRevision: 1,
    requestId: "request-save",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
    draft: { steps },
  };
  for (const patch of [
    { revision: 3 }, { id: "replacement" }, { brandId: "other" }, { threadId: "other" },
    { campaignId: "other" }, { campaignVersion: "campaign:creator-studio:2222222222222222" }, { steps: [] },
    { updatedAt: "not-a-date" },
  ]) {
    const client = { rpc: async () => ({ data: { ...rpcPlan, ...patch }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(saveStudioCampaignPlan(client, actor, input)).rejects.toMatchObject({ status: 503 });
  }
  const rpc = vi.fn();
  for (const patch of [
    { expectedPlanId: null }, { expectedRevision: 0 }, { expectedRevision: -1 }, { brandId: "" },
    { threadId: " " }, { reference: { ...input.reference, campaignVersion: "bad" } },
    { reference: { ...input.reference, campaignId: "" } }, { reference: { ...input.reference, campaignTitle: "x".repeat(81) } },
    { draft: { steps: [] } }, { draft: { steps: [{ id: "x".repeat(81), text: "One", done: false }] } },
  ]) {
    await expect(saveStudioCampaignPlan({ rpc } as unknown as Pick<SupabaseClient, "rpc">, actor, { ...input, ...patch }))
      .rejects.toMatchObject({ code: "INVALID_CAMPAIGN_PLAN", status: 400 });
  }
  expect(rpc).not.toHaveBeenCalled();
});

it("maps database failures to typed plan persistence errors", async () => {
  for (const [error, code, status] of [
    [{ message: "STALE_CAMPAIGN_PLAN" }, "STALE_CAMPAIGN_PLAN", 409],
    [{ message: "STALE_CAMPAIGN_CONTEXT" }, "STALE_CAMPAIGN_CONTEXT", 409],
    [{ message: "CAMPAIGN_REQUEST_MISMATCH" }, "CAMPAIGN_REQUEST_MISMATCH", 409],
    [{ message: "INVALID_CAMPAIGN_PLAN" }, "INVALID_CAMPAIGN_PLAN", 400],
    [{ message: "NOT_FOUND" }, "NOT_FOUND", 404],
    [{ code: "PGRST202", message: "missing" }, "CAMPAIGN_PLAN_UNAVAILABLE", 503],
  ] as const) {
    const client = { rpc: async () => ({ data: null, error }) } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(saveStudioCampaignPlan(client, actor, {
      brandId: "brand-1",
      threadId: "thread-1",
      expectedPlanId: "plan-1",
      expectedRevision: 1,
      requestId: `request-${code}`,
      reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: { steps },
    })).rejects.toMatchObject({ code, status });
  }
});

it("maps the revision-safe step toggle and rejects a mismatched step response", async () => {
  const toggled = {
    ...rpcPlan,
    revision: 3,
    steps: [{ ...steps[0], done: true }, steps[1]],
  };
  const rpc = vi.fn(async () => ({ data: toggled, error: null }));
  const result = await setStudioCampaignPlanStep({ rpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    brandId: "brand-1",
    threadId: "thread-1",
    expectedPlanId: "plan-1",
    expectedRevision: 2,
    stepId: " caption ",
    done: true,
    requestId: "request-step",
  });
  expect(result.steps[0].done).toBe(true);
  expect(result.revision).toBe(3);
  expect(rpc).toHaveBeenCalledWith("set_studio_campaign_plan_step", {
    p_workspace: "workspace-1",
    p_creator: "creator-1",
    p_brand: "brand-1",
    p_thread: "thread-1",
    p_plan: "plan-1",
    p_revision: 2,
    p_step: "caption",
    p_done: true,
    p_request: "request-step",
  });
  const staleShape = { rpc: async () => ({ data: { ...rpcPlan, revision: 3 }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(setStudioCampaignPlanStep(staleShape, actor, {
    brandId: "brand-1", threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption", done: true, requestId: "request-step-2",
  })).rejects.toMatchObject({ status: 503 });
  const invalidRpc = vi.fn();
  for (const patch of [{ expectedRevision: 0 }, { stepId: "x".repeat(81) }, { threadId: "" }]) {
    await expect(setStudioCampaignPlanStep({ rpc: invalidRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
      brandId: "brand-1", threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption", done: true, requestId: "request-invalid", ...patch,
    })).rejects.toMatchObject({ status: 400 });
  }
  expect(invalidRpc).not.toHaveBeenCalled();
});

it("maps plan removal, dismissal and restoration to their exact RPC arguments", async () => {
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: { removed: true }, error: null })
    .mockResolvedValueOnce({ data: { dismissed: true, campaignVersion: version1 }, error: null })
    .mockResolvedValueOnce({ data: { dismissed: false, campaignVersion: version1 }, error: null });
  const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(removeStudioCampaignPlan(client, actor, {
    brandId: "brand-1", threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 2, requestId: "request-remove",
  })).resolves.toEqual({ removed: true });
  await expect(dismissStudioCampaignPlanOffer(client, actor, { threadId: "thread-1", campaignVersion: ` ${version1} ` }))
    .resolves.toEqual({ dismissed: true, campaignVersion: version1 });
  await expect(restoreStudioCampaignPlanOffer(client, actor, { threadId: "thread-1", campaignVersion: version1 }))
    .resolves.toEqual({ dismissed: false, campaignVersion: version1 });
  expect(rpc).toHaveBeenNthCalledWith(1, "remove_studio_campaign_plan", {
    p_workspace: "workspace-1", p_creator: "creator-1", p_brand: "brand-1", p_thread: "thread-1",
    p_plan: "plan-1", p_revision: 2, p_request: "request-remove",
  });
  expect(rpc).toHaveBeenNthCalledWith(2, "dismiss_studio_campaign_plan", {
    p_workspace: "workspace-1", p_creator: "creator-1", p_thread: "thread-1", p_campaign_version: version1,
  });
  expect(rpc).toHaveBeenNthCalledWith(3, "restore_studio_campaign_plan_dismissal", {
    p_workspace: "workspace-1", p_creator: "creator-1", p_thread: "thread-1", p_campaign_version: version1,
  });

  const malformed = { rpc: async () => ({ data: { removed: false, dismissed: "wrong" }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(removeStudioCampaignPlan(malformed, actor, {
    brandId: "brand-1", threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 2, requestId: "request-bad",
  })).rejects.toMatchObject({ status: 503 });
  await expect(dismissStudioCampaignPlanOffer(malformed, actor, { threadId: "thread-1", campaignVersion: version1 }))
    .rejects.toMatchObject({ status: 503 });
  await expect(restoreStudioCampaignPlanOffer(malformed, actor, { threadId: "thread-1", campaignVersion: version1 }))
    .rejects.toMatchObject({ status: 503 });

  const invalidRpc = vi.fn();
  await expect(dismissStudioCampaignPlanOffer({ rpc: invalidRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, { threadId: "thread-1", campaignVersion: "bad" }))
    .rejects.toMatchObject({ status: 400 });
  await expect(removeStudioCampaignPlan({ rpc: invalidRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    brandId: "brand-1", threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 0, requestId: "request-invalid",
  })).rejects.toMatchObject({ status: 400 });
  expect(invalidRpc).not.toHaveBeenCalled();
});

it("maps step linking and clearing to their exact RPC arguments and validates the reply", async () => {
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: { planId: "plan-1", planRevision: 2, stepId: "caption" }, error: null })
    .mockResolvedValueOnce({ data: { cleared: true }, error: null });
  const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(linkStudioCampaignPlanStep(client, actor, {
    threadId: "thread-1", planId: "plan-1", planRevision: 2, stepId: " caption ",
  })).resolves.toEqual({ planId: "plan-1", planRevision: 2, stepId: "caption" });
  await expect(clearStudioCampaignPlanStepLink(client, actor, { threadId: "thread-1" })).resolves.toEqual({ cleared: true });
  expect(rpc).toHaveBeenNthCalledWith(1, "link_studio_campaign_plan_step", {
    p_workspace: "workspace-1", p_creator: "creator-1", p_thread: "thread-1",
    p_plan: "plan-1", p_revision: 2, p_step: "caption",
  });
  expect(rpc).toHaveBeenNthCalledWith(2, "clear_studio_campaign_plan_step_link", {
    p_workspace: "workspace-1", p_creator: "creator-1", p_thread: "thread-1",
  });

  const mismatched = { rpc: async () => ({ data: { planId: "other", planRevision: 2, stepId: "caption" }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(linkStudioCampaignPlanStep(mismatched, actor, {
    threadId: "thread-1", planId: "plan-1", planRevision: 2, stepId: "caption",
  })).rejects.toMatchObject({ status: 503 });
  const malformedClear = { rpc: async () => ({ data: { cleared: false }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(clearStudioCampaignPlanStepLink(malformedClear, actor, { threadId: "thread-1" })).rejects.toMatchObject({ status: 503 });
  const invalidRpc = vi.fn();
  await expect(linkStudioCampaignPlanStep({ rpc: invalidRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    threadId: "thread-1", planId: "plan-1", planRevision: 0, stepId: "caption",
  })).rejects.toMatchObject({ status: 400 });
  expect(invalidRpc).not.toHaveBeenCalled();
});
