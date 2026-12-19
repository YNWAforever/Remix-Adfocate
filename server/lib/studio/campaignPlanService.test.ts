// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import {
  clearStudioThreadCampaignPlanStepLink,
  dismissStudioThreadCampaignPlanOffer,
  linkStudioThreadCampaignPlanStep,
  readStudioThreadCampaignPlanState,
  removeStudioThreadCampaignPlan,
  restoreStudioThreadCampaignPlanOffer,
  saveStudioThreadCampaignPlan,
  setStudioThreadCampaignPlanStep,
} from "./campaignPlanService.js";

const actorKey = { workspaceId: "workspace-1", creatorId: "creator-1" };
const threadId = "thread-1";
const brandId = "brand-1";
const version1 = "campaign:creator-studio:1111111111111111";
const steps = [
  { id: "caption", text: "Draft the caption", done: false },
  { id: "shot-list", text: "Create the shot list", done: false },
];
const threadRow = {
  id: threadId,
  workspace_id: actorKey.workspaceId,
  creator_id: actorKey.creatorId,
  title: "Weekend plan",
  initial_prompt: null,
  topic: "creation",
  mission_id: null,
  conversation_id: "conversation-1",
  revision: 0,
  created_at: "2026-12-18T00:00:00Z",
  brand_id: brandId,
};
const planRow = {
  id: "plan-1",
  workspace_id: actorKey.workspaceId,
  creator_id: actorKey.creatorId,
  thread_id: threadId,
  brand_id: brandId,
  campaign_id: "campaign-1",
  campaign_version: version1,
  campaign_title: "Weekend brunch",
  revision: 2,
  steps,
  updated_at: "2026-12-18T00:00:00Z",
};
const rpcPlan = {
  id: "plan-1",
  threadId,
  brandId,
  campaignId: "campaign-1",
  campaignVersion: version1,
  campaignTitle: "Weekend brunch",
  revision: 2,
  steps,
  updatedAt: "2026-12-18T00:00:00Z",
};

function fakeClient(options: {
  thread?: Record<string, unknown> | null;
  threadError?: { code?: string; message?: string } | null;
  planRow?: Record<string, unknown> | null;
  dismissals?: Array<Record<string, unknown>>;
  linkRow?: Record<string, unknown> | null;
  rpc?: ReturnType<typeof vi.fn>;
  failThreadLookup?: boolean;
}) {
  const rows: Record<string, Array<Record<string, unknown>>> = {
    studio_threads: options.thread ? [options.thread] : [],
    studio_campaign_plans: options.planRow ? [options.planRow] : [],
    studio_campaign_plan_dismissals: options.dismissals ?? [],
    studio_campaign_plan_links: options.linkRow ? [options.linkRow] : [],
  };
  const threadFilters: Array<Array<[string, unknown]>> = [];
  let tableCalls = 0;
  const from = (table: string) => {
    tableCalls += 1;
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
    builder.maybeSingle = async () => {
      if (table === "studio_threads") {
        if (options.failThreadLookup) throw new Error("unexpected query");
        threadFilters.push([...filters]);
      }
      return {
        data: matching()[0] ?? null,
        error: table === "studio_threads" ? (options.threadError ?? null) : null,
      };
    };
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: matching(), error: null }).then(resolve, reject);
    return builder;
  };
  const rpc = options.rpc ?? vi.fn();
  return {
    client: { from, rpc } as unknown as Pick<SupabaseClient, "from" | "rpc">,
    rpc,
    threadFilters,
    tableCalls: () => tableCalls,
  };
}

it("reads only the owned thread's brand-scoped state and maps its link and dismissals", async () => {
  const fake = fakeClient({
    thread: threadRow,
    planRow,
    dismissals: [{
      workspace_id: actorKey.workspaceId, creator_id: actorKey.creatorId, thread_id: threadId, campaign_version: version1,
    }],
    linkRow: {
      workspace_id: actorKey.workspaceId, creator_id: actorKey.creatorId, thread_id: threadId,
      plan_id: "plan-1", plan_revision: 2, step_id: "caption",
    },
  });
  const state = await readStudioThreadCampaignPlanState(fake.client, actorKey, " thread-1 ");
  expect(state).toEqual({
    plan: {
      id: "plan-1", threadId, brandId, campaignId: "campaign-1", campaignVersion: version1,
      campaignTitle: "Weekend brunch", revision: 2, steps, updatedAt: "2026-12-18T00:00:00.000Z",
    },
    dismissedVersions: [version1],
    linkedStep: { planId: "plan-1", planRevision: 2, stepId: "caption" },
  });
  expect(fake.threadFilters).toEqual([[
    ["id", threadId], ["creator_id", actorKey.creatorId], ["workspace_id", actorKey.workspaceId],
  ]]);
});

it("treats a personal thread as the creator's own brand for plan reads and writes", async () => {
  const personalThread = { ...threadRow, id: "thread-personal", brand_id: null };
  const personalPlan = { ...planRow, thread_id: "thread-personal", brand_id: actorKey.creatorId };
  const read = fakeClient({ thread: personalThread, planRow: personalPlan });
  const state = await readStudioThreadCampaignPlanState(read.client, actorKey, "thread-personal");
  expect(state.plan?.brandId).toBe(actorKey.creatorId);

  const rpc = vi.fn(async () => ({
    data: { ...rpcPlan, threadId: "thread-personal", brandId: actorKey.creatorId, revision: 1 },
    error: null,
  }));
  const save = fakeClient({ thread: personalThread, rpc });
  const created = await saveStudioThreadCampaignPlan(save.client, actorKey, {
    threadId: "thread-personal",
    expectedPlanId: null,
    expectedRevision: 0,
    requestId: "request-create",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
    draft: { steps },
  });
  expect(created.brandId).toBe(actorKey.creatorId);
  expect(rpc).toHaveBeenCalledWith("save_studio_campaign_plan", expect.objectContaining({
    p_brand: actorKey.creatorId, p_thread: "thread-personal", p_plan: null, p_revision: 0,
  }));
});

it("derives the brand from the owned thread for save, step and removal commands", async () => {
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: rpcPlan, error: null })
    .mockResolvedValueOnce({
      data: { ...rpcPlan, revision: 3, steps: [{ ...steps[0], done: true }, steps[1]] },
      error: null,
    })
    .mockResolvedValueOnce({ data: { removed: true }, error: null });
  const fake = fakeClient({ thread: threadRow, rpc });
  const saveInput = {
    threadId,
    expectedPlanId: "plan-1",
    expectedRevision: 1,
    requestId: "request-save",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" },
    draft: { steps },
  };
  // A request body cannot override the server-derived brand.
  await saveStudioThreadCampaignPlan(fake.client, actorKey, Object.assign({}, saveInput, { brandId: "other-brand" }));
  const toggled = await setStudioThreadCampaignPlanStep(fake.client, actorKey, {
    threadId, expectedPlanId: "plan-1", expectedRevision: 2, stepId: "caption", done: true, requestId: "request-step",
  });
  await removeStudioThreadCampaignPlan(fake.client, actorKey, {
    threadId, expectedPlanId: "plan-1", expectedRevision: 3, requestId: "request-remove",
  });
  expect(toggled.steps[0].done).toBe(true);
  expect(rpc).toHaveBeenNthCalledWith(1, "save_studio_campaign_plan", expect.objectContaining({
    p_brand: brandId, p_thread: threadId, p_creator: actorKey.creatorId, p_workspace: actorKey.workspaceId,
  }));
  expect(rpc).toHaveBeenNthCalledWith(2, "set_studio_campaign_plan_step", expect.objectContaining({
    p_brand: brandId, p_thread: threadId, p_plan: "plan-1", p_revision: 2, p_step: "caption", p_done: true,
  }));
  expect(rpc).toHaveBeenNthCalledWith(3, "remove_studio_campaign_plan", expect.objectContaining({
    p_brand: brandId, p_thread: threadId, p_plan: "plan-1", p_revision: 3,
  }));
  expect(fake.threadFilters).toHaveLength(3);
});

it("derives ownership for dismissal, restore and step-link commands", async () => {
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: { dismissed: true, campaignVersion: version1 }, error: null })
    .mockResolvedValueOnce({ data: { dismissed: false, campaignVersion: version1 }, error: null })
    .mockResolvedValueOnce({ data: { planId: "plan-1", planRevision: 2, stepId: "caption" }, error: null })
    .mockResolvedValueOnce({ data: { cleared: true }, error: null });
  const fake = fakeClient({ thread: threadRow, rpc });
  await dismissStudioThreadCampaignPlanOffer(fake.client, actorKey, { threadId, campaignVersion: version1 });
  await restoreStudioThreadCampaignPlanOffer(fake.client, actorKey, { threadId, campaignVersion: version1 });
  await linkStudioThreadCampaignPlanStep(fake.client, actorKey, {
    threadId, planId: "plan-1", planRevision: 2, stepId: "caption",
  });
  await clearStudioThreadCampaignPlanStepLink(fake.client, actorKey, { threadId });
  expect(rpc).toHaveBeenNthCalledWith(1, "dismiss_studio_campaign_plan", {
    p_workspace: actorKey.workspaceId, p_creator: actorKey.creatorId, p_thread: threadId, p_campaign_version: version1,
  });
  expect(rpc).toHaveBeenNthCalledWith(2, "restore_studio_campaign_plan_dismissal", {
    p_workspace: actorKey.workspaceId, p_creator: actorKey.creatorId, p_thread: threadId, p_campaign_version: version1,
  });
  expect(rpc).toHaveBeenNthCalledWith(3, "link_studio_campaign_plan_step", {
    p_workspace: actorKey.workspaceId, p_creator: actorKey.creatorId, p_thread: threadId,
    p_plan: "plan-1", p_revision: 2, p_step: "caption",
  });
  expect(rpc).toHaveBeenNthCalledWith(4, "clear_studio_campaign_plan_step_link", {
    p_workspace: actorKey.workspaceId, p_creator: actorKey.creatorId, p_thread: threadId,
  });
  expect(fake.threadFilters).toHaveLength(4);
});

it("rejects a missing, foreign or failed thread lookup before any plan RPC", async () => {
  const rpc = vi.fn();
  const saveInput = {
    threadId, expectedPlanId: "plan-1", expectedRevision: 1, requestId: "request-save",
    reference: { campaignId: "campaign-1", campaignVersion: version1, campaignTitle: "Weekend brunch" }, draft: { steps },
  };
  const missing = fakeClient({ thread: null, rpc });
  await expect(saveStudioThreadCampaignPlan(missing.client, actorKey, saveInput))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  await expect(dismissStudioThreadCampaignPlanOffer(missing.client, actorKey, { threadId, campaignVersion: version1 }))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  await expect(linkStudioThreadCampaignPlanStep(missing.client, actorKey, { threadId, planId: "plan-1", planRevision: 2, stepId: "caption" }))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  await expect(readStudioThreadCampaignPlanState(missing.client, actorKey, threadId))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  expect(rpc).not.toHaveBeenCalled();

  const foreign = fakeClient({ thread: { ...threadRow, creator_id: "other-creator" }, rpc });
  await expect(saveStudioThreadCampaignPlan(foreign.client, actorKey, saveInput))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  const otherWorkspace = fakeClient({ thread: { ...threadRow, workspace_id: "other-workspace" }, rpc });
  await expect(saveStudioThreadCampaignPlan(otherWorkspace.client, actorKey, saveInput))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  expect(rpc).not.toHaveBeenCalled();

  const failed = fakeClient({ thread: null, threadError: { code: "42501", message: "permission denied" }, rpc });
  await expect(readStudioThreadCampaignPlanState(failed.client, actorKey, threadId))
    .rejects.toMatchObject({ code: "CAMPAIGN_PLAN_UNAVAILABLE", status: 503 });
  expect(rpc).not.toHaveBeenCalled();

  const untrimmed = fakeClient({ thread: threadRow, rpc });
  await expect(readStudioThreadCampaignPlanState(untrimmed.client, actorKey, "   "))
    .rejects.toMatchObject({ code: "INVALID_CAMPAIGN_PLAN", status: 400 });
  expect(untrimmed.tableCalls()).toBe(0);
});
