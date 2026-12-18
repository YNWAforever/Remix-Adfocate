// @vitest-environment node
import { expect, it } from "vitest";
import {
  createCampaignPlanPreviewClient,
  type CampaignPlanPreviewRequest,
} from "./campaignPlanPreviewClient";
import type { CampaignPlan } from "./campaignPlan";

const version = "campaign:creator-studio:1111111111111111";
const plan: CampaignPlan = {
  id: "plan-1",
  threadId: "thread-1",
  brandId: "brand-1",
  campaignId: "campaign-1",
  campaignVersion: version,
  campaignTitle: "Weekend brunch",
  revision: 2,
  steps: [{ id: "caption", text: "Draft the caption", done: false }],
  updatedAt: "2026-12-18T00:00:00.000Z",
};

it("reads state and sends every guarded preview command with the exact route body", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  let next: unknown = null;
  const request: CampaignPlanPreviewRequest = async <T,>(path: string, init?: RequestInit) => {
    calls.push({ path, init });
    return next as T;
  };
  const client = createCampaignPlanPreviewClient(request);
  const bodyAt = (index: number) => JSON.parse(String(calls[index]?.init?.body)) as Record<string, unknown>;

  const state = { plan: null, dismissedVersions: [], linkedStep: null };
  next = state;
  await expect(client.read("thread/1")).resolves.toBe(state);
  expect(calls[0]).toEqual({ path: "/studio/campaign-plan-preview/threads/thread%2F1", init: undefined });

  next = plan;
  await expect(client.save({
    threadId: "thread-1",
    expectedPlanId: null,
    expectedRevision: 0,
    requestId: "request-1",
    reference: { campaignId: "campaign-1", campaignVersion: version, campaignTitle: "Weekend brunch" },
    draft: { steps: plan.steps },
  })).resolves.toBe(plan);
  expect(calls[1].path).toBe("/studio/campaign-plan-preview/threads/thread-1/commands");
  expect(calls[1].init?.method).toBe("POST");
  expect(bodyAt(1)).toEqual({
    action: "save_plan",
    requestId: "request-1",
    expectedPlanId: null,
    expectedRevision: 0,
    reference: { campaignId: "campaign-1", campaignVersion: version, campaignTitle: "Weekend brunch" },
    draft: { steps: plan.steps },
  });

  next = plan;
  await expect(client.toggleStep({
    threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 1, stepId: "caption", done: true, requestId: "request-2",
  })).resolves.toBe(plan);
  expect(bodyAt(2)).toEqual({
    action: "toggle_step", requestId: "request-2", expectedPlanId: "plan-1", expectedRevision: 1, stepId: "caption", done: true,
  });

  next = { removed: true };
  await expect(client.removePlan({
    threadId: "thread-1", expectedPlanId: "plan-1", expectedRevision: 2, requestId: "request-3",
  })).resolves.toEqual({ removed: true });
  expect(bodyAt(3)).toEqual({ action: "remove_plan", requestId: "request-3", expectedPlanId: "plan-1", expectedRevision: 2 });

  next = { dismissed: true, campaignVersion: version };
  await expect(client.dismissOffer({ threadId: "thread-1", campaignVersion: version })).resolves.toEqual(next);
  expect(bodyAt(4)).toEqual({ action: "dismiss_offer", campaignVersion: version });
  next = { dismissed: false, campaignVersion: version };
  await expect(client.restoreOffer({ threadId: "thread-1", campaignVersion: version })).resolves.toEqual(next);
  expect(bodyAt(5)).toEqual({ action: "restore_offer", campaignVersion: version });

  next = { planId: "plan-1", planRevision: 2, stepId: "caption" };
  await expect(client.linkStep({ threadId: "thread-1", planId: "plan-1", planRevision: 2, stepId: "caption" })).resolves.toEqual(next);
  expect(bodyAt(6)).toEqual({ action: "link_step", planId: "plan-1", planRevision: 2, stepId: "caption" });

  next = { cleared: true };
  await expect(client.clearLink({ threadId: "thread-1" })).resolves.toEqual({ cleared: true });
  expect(bodyAt(7)).toEqual({ action: "clear_link" });
  expect(calls).toHaveLength(8);
});

it("propagates guarded-route failures without retrying", async () => {
  const failure = Object.assign(new Error("campaign_plan_preview_disabled"), {
    status: 404,
    code: "campaign_plan_preview_disabled",
  });
  let attempts = 0;
  const request: CampaignPlanPreviewRequest = async () => {
    attempts += 1;
    throw failure;
  };
  const client = createCampaignPlanPreviewClient(request);
  await expect(client.read("thread-1")).rejects.toBe(failure);
  await expect(client.clearLink({ threadId: "thread-1" })).rejects.toBe(failure);
  expect(attempts).toBe(2);
});
