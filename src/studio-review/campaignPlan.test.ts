import { describe, expect, it } from "vitest";
import { CAMPAIGN_PLAN_LIMITS } from "@/lib/studio/campaignPlan";
import { createReviewCampaignPlanClient } from "./campaignPlan";

const reference = {
  campaignId: "campaign-weekend",
  campaignVersion: "campaign:creator-studio:1111111111111111",
  campaignTitle: "Weekend brunch",
};
const steps = [
  { id: "one", text: "  Draft the caption  ", done: false },
  { id: "two", text: "Create the shot list", done: true },
];

describe("review campaign plan client", () => {
  it("confirms, revises and removes a thread-local plan with request-order checks", () => {
    const client = createReviewCampaignPlanClient();
    expect(client.current("thread-a")).toBeNull();
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps } });
    expect(saved).toMatchObject({ threadId: "thread-a", brandId: null, revision: 1, ...reference });
    expect(saved.id).toMatch(/^campaign-plan-/);
    expect(saved.steps).toEqual([
      { id: "one", text: "Draft the caption", done: false },
      { id: "two", text: "Create the shot list", done: true },
    ]);
    expect(client.current("thread-b")).toBeNull();
    const clone = client.current("thread-a")!;
    expect(clone).not.toBe(client.current("thread-a"));
    expect(clone.steps[0]).not.toBe(client.current("thread-a")?.steps[0]);
    expect(() => client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps },
    })).toThrow("STALE_CAMPAIGN_PLAN");
    client.remove({ threadId: "thread-a", expectedRevision: 1 });
    expect(client.current("thread-a")).toBeNull();
    expect(() => client.remove({ threadId: "thread-a", expectedRevision: 1 })).toThrow("CAMPAIGN_PLAN_NOT_FOUND");
  });

  it("toggles one step, rejects stale revisions and preserves plan identity when edited", () => {
    const client = createReviewCampaignPlanClient();
    const saved = client.save({ threadId: "thread-a", brandId: "brand-1", expectedRevision: 0, reference, draft: { steps } });
    const checked = client.toggle({ threadId: "thread-a", expectedRevision: saved.revision, stepId: "one", done: true });
    expect(checked).toMatchObject({ id: saved.id, revision: 2, brandId: "brand-1" });
    expect(checked.steps[0].done).toBe(true);
    expect(checked.steps[1].done).toBe(true);
    expect(() => client.toggle({ threadId: "thread-a", expectedRevision: 1, stepId: "two", done: false })).toThrow("STALE_CAMPAIGN_PLAN");
    expect(() => client.toggle({ threadId: "thread-a", expectedRevision: 2, stepId: "missing", done: false })).toThrow("CAMPAIGN_PLAN_STEP_NOT_FOUND");
    const nextReference = { ...reference, campaignTitle: "Weekend brunch and tasting", campaignVersion: "campaign:creator-studio:2222222222222222" };
    const revised = client.save({
      threadId: "thread-a", brandId: "brand-1", expectedRevision: 2, reference: nextReference,
      draft: { steps: [{ id: "one", text: "Write a warm caption", done: true }] },
    });
    expect(revised).toMatchObject({ id: saved.id, revision: 3, campaignTitle: "Weekend brunch and tasting" });
    expect(revised.steps).toEqual([{ id: "one", text: "Write a warm caption", done: true }]);
    expect(() => client.remove({ threadId: "thread-a", expectedRevision: 2 })).toThrow("STALE_CAMPAIGN_PLAN");
    expect(client.current("thread-a")).toMatchObject({ revision: 3 });
    client.remove({ threadId: "thread-a", expectedRevision: 3 });
    expect(client.current("thread-a")).toBeNull();
  });

  it("remembers a dismissed suggestion per thread and campaign version", () => {
    const client = createReviewCampaignPlanClient();
    client.dismiss("thread-a", reference.campaignVersion);
    expect(client.isDismissed("thread-a", reference.campaignVersion)).toBe(true);
    client.restoreDismissal("thread-a", reference.campaignVersion);
    expect(client.isDismissed("thread-a", reference.campaignVersion)).toBe(false);
    client.dismiss("thread-a", reference.campaignVersion);
    expect(client.isDismissed("thread-b", reference.campaignVersion)).toBe(false);
    expect(client.isDismissed("thread-a", "another-version")).toBe(false);
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps } });
    client.save({
      threadId: "thread-a", brandId: null, expectedRevision: saved.revision, reference,
      draft: { steps: [{ id: "one", text: "Write a warm caption", done: false }] },
    });
    expect(client.isDismissed("thread-a", reference.campaignVersion)).toBe(false);
  });

  it("rejects empty or oversized edits and missing campaign references before saving", () => {
    const client = createReviewCampaignPlanClient();
    for (const draft of [
      { steps: [] },
      { steps: [{ id: "one", text: " ", done: false }] },
      { steps: Array.from({ length: CAMPAIGN_PLAN_LIMITS.steps + 1 }, (_, i) => ({ id: `s${i}`, text: "Step", done: false })) },
    ]) {
      expect(() => client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft }))
        .toThrow("INVALID_CAMPAIGN_PLAN");
    }
    expect(() => client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference: { ...reference, campaignTitle: " " }, draft: { steps } }))
      .toThrow("INVALID_CAMPAIGN_PLAN");
    expect(client.current("thread-a")).toBeNull();
  });
});
