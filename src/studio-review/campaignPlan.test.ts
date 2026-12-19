import { describe, expect, it } from "vitest";
import { CAMPAIGN_ANGLE_LIMITS } from "@/lib/studio/campaignAngle";
import { CAMPAIGN_HOOK_LIMITS } from "@/lib/studio/campaignHooks";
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

  it("remembers confirmed direction per thread and clears it when the plan identity or campaign version changes", () => {
    const client = createReviewCampaignPlanClient();
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps } });
    expect(client.currentDirection("thread-a")).toBeNull();
    const direction = { threadId: "thread-a", planId: saved.id, campaignVersion: reference.campaignVersion };
    client.saveDirection({ ...direction, angle: "  先從十點開門說起  ", hook: "  十點開門，剛好趕上週末早午餐  " });
    expect(client.currentDirection("thread-a")).toEqual({
      planId: saved.id, campaignVersion: reference.campaignVersion, angle: "先從十點開門說起", hook: "十點開門，剛好趕上週末早午餐",
    });
    const clone = client.currentDirection("thread-a")!;
    expect(clone).not.toBe(client.currentDirection("thread-a"));
    expect(client.currentDirection("thread-b")).toBeNull();
    expect(client.currentDirection("thread-a")?.planId).toBe(saved.id);

    const toggled = client.toggle({ threadId: "thread-a", expectedRevision: saved.revision, stepId: "one", done: true });
    expect(client.currentDirection("thread-a")?.hook).toBe("十點開門，剛好趕上週末早午餐");
    client.clearDirection("thread-a");
    expect(client.currentDirection("thread-a")).toBeNull();
    client.saveDirection({ ...direction, angle: "保留角度", hook: "句".repeat(CAMPAIGN_HOOK_LIMITS.text + 1) });
    expect(client.currentDirection("thread-a")).toMatchObject({ angle: "保留角度", hook: null });
    client.saveDirection({ ...direction, planId: "other-plan", angle: "不應覆蓋", hook: null });
    expect(client.currentDirection("thread-a")).toMatchObject({ angle: "保留角度", hook: null });
    client.saveDirection({ ...direction, angle: "保".repeat(CAMPAIGN_ANGLE_LIMITS.text + 1), hook: null });
    expect(client.currentDirection("thread-a")).toMatchObject({ angle: "保留角度", hook: null });

    const edited = client.save({ threadId: "thread-a", brandId: null, expectedRevision: toggled.revision, reference, draft: { steps } });
    expect(client.currentDirection("thread-a")).toMatchObject({ planId: saved.id, angle: "保留角度", hook: null });
    const nextReference = { ...reference, campaignVersion: "campaign:creator-studio:3333333333333333" };
    const next = client.save({ threadId: "thread-a", brandId: null, expectedRevision: edited.revision, reference: nextReference, draft: { steps } });
    expect(next.id).toBe(saved.id);
    expect(client.currentDirection("thread-a")).toBeNull();
    client.saveDirection({ ...direction, angle: "舊版本", hook: null });
    expect(client.currentDirection("thread-a")).toBeNull();
    client.saveDirection({ threadId: "thread-a", planId: next.id, campaignVersion: nextReference.campaignVersion, angle: "新版本角度", hook: null });
    expect(client.currentDirection("thread-a")).toMatchObject({ campaignVersion: nextReference.campaignVersion, angle: "新版本角度" });
    client.remove({ threadId: "thread-a", expectedRevision: next.revision });
    expect(client.currentDirection("thread-a")).toBeNull();
  });

  it("remembers a minimized plan per thread and identity across progress toggles, then opens after editing or removal", () => {
    const client = createReviewCampaignPlanClient();
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps } });
    expect(client.isPlanMinimized("thread-a", saved.id, saved.campaignVersion)).toBe(false);
    client.setPlanMinimized({ threadId: "thread-a", planId: saved.id, campaignVersion: saved.campaignVersion, minimized: true });
    expect(client.isPlanMinimized("thread-a", saved.id, saved.campaignVersion)).toBe(true);
    expect(client.isPlanMinimized("thread-b", saved.id, saved.campaignVersion)).toBe(false);
    expect(client.isPlanMinimized("thread-a", "other-plan", saved.campaignVersion)).toBe(false);
    client.setPlanMinimized({ threadId: "thread-a", planId: "other-plan", campaignVersion: saved.campaignVersion, minimized: true });
    expect(client.isPlanMinimized("thread-a", saved.id, saved.campaignVersion)).toBe(true);

    const toggled = client.toggle({ threadId: "thread-a", expectedRevision: saved.revision, stepId: "one", done: true });
    expect(client.isPlanMinimized("thread-a", toggled.id, toggled.campaignVersion)).toBe(true);
    client.setPlanMinimized({ threadId: "thread-a", planId: toggled.id, campaignVersion: toggled.campaignVersion, minimized: false });
    expect(client.isPlanMinimized("thread-a", toggled.id, toggled.campaignVersion)).toBe(false);
    client.setPlanMinimized({ threadId: "thread-a", planId: toggled.id, campaignVersion: toggled.campaignVersion, minimized: true });

    const edited = client.save({ threadId: "thread-a", brandId: null, expectedRevision: toggled.revision, reference, draft: { steps } });
    expect(client.isPlanMinimized("thread-a", edited.id, edited.campaignVersion)).toBe(false);
    client.setPlanMinimized({ threadId: "thread-a", planId: edited.id, campaignVersion: edited.campaignVersion, minimized: true });
    client.remove({ threadId: "thread-a", expectedRevision: edited.revision });
    expect(client.isPlanMinimized("thread-a", edited.id, edited.campaignVersion)).toBe(false);
  });

  it("remembers an explicit next step per plan, keeps it through unrelated edits, and clears it when it stops being eligible", () => {
    const client = createReviewCampaignPlanClient();
    const twoOpen = [{ id: "one", text: "Draft the caption", done: false }, { id: "two", text: "Create the shot list", done: false }];
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps: twoOpen } });
    expect(client.currentNextStep("thread-a", saved.id, saved.campaignVersion)).toBeNull();
    client.saveNextStep({ threadId: "thread-a", planId: saved.id, campaignVersion: saved.campaignVersion, stepId: "two" });
    expect(client.currentNextStep("thread-a", saved.id, saved.campaignVersion)).toBe("two");
    expect(client.currentNextStep("thread-b", saved.id, saved.campaignVersion)).toBeNull();
    expect(client.currentNextStep("thread-a", "other-plan", saved.campaignVersion)).toBeNull();
    client.saveNextStep({ threadId: "thread-a", planId: "other-plan", campaignVersion: saved.campaignVersion, stepId: "one" });
    expect(client.currentNextStep("thread-a", saved.id, saved.campaignVersion)).toBe("two");

    const toggled = client.toggle({ threadId: "thread-a", expectedRevision: saved.revision, stepId: "one", done: true });
    expect(client.currentNextStep("thread-a", toggled.id, toggled.campaignVersion)).toBe("two");
    const edited = client.save({ threadId: "thread-a", brandId: null, expectedRevision: toggled.revision, reference, draft: { steps: twoOpen } });
    expect(client.currentNextStep("thread-a", edited.id, edited.campaignVersion)).toBe("two");
    const removedChoice = client.save({
      threadId: "thread-a", brandId: null, expectedRevision: edited.revision, reference,
      draft: { steps: [{ id: "one", text: "Draft the caption", done: false }] },
    });
    expect(client.currentNextStep("thread-a", removedChoice.id, removedChoice.campaignVersion)).toBeNull();

    client.saveNextStep({ threadId: "thread-a", planId: removedChoice.id, campaignVersion: removedChoice.campaignVersion, stepId: "one" });
    const completed = client.toggle({ threadId: "thread-a", expectedRevision: removedChoice.revision, stepId: "one", done: true });
    expect(client.currentNextStep("thread-a", completed.id, completed.campaignVersion)).toBeNull();
    const nextReference = { ...reference, campaignVersion: "campaign:creator-studio:4444444444444444" };
    const replaced = client.save({ threadId: "thread-a", brandId: null, expectedRevision: completed.revision, reference: nextReference, draft: { steps: twoOpen } });
    client.saveNextStep({ threadId: "thread-a", planId: replaced.id, campaignVersion: replaced.campaignVersion, stepId: "two" });
    expect(client.currentNextStep("thread-a", replaced.id, replaced.campaignVersion)).toBe("two");
    client.remove({ threadId: "thread-a", expectedRevision: replaced.revision });
    expect(client.currentNextStep("thread-a", replaced.id, replaced.campaignVersion)).toBeNull();
  });

  it("remembers a dismissed next step per thread and clears it when that step changes", () => {
    const client = createReviewCampaignPlanClient();
    const twoOpen = [{ id: "one", text: "Draft the caption", done: false }, { id: "two", text: "Create the shot list", done: false }];
    const saved = client.save({ threadId: "thread-a", brandId: null, expectedRevision: 0, reference, draft: { steps: twoOpen } });
    client.saveDismissedNextStep({ threadId: "thread-a", planId: saved.id, campaignVersion: saved.campaignVersion, stepId: "one" });
    expect(client.currentDismissedNextStep("thread-a", saved.id, saved.campaignVersion)).toBe("one");
    expect(client.currentDismissedNextStep("thread-b", saved.id, saved.campaignVersion)).toBeNull();
    const toggled = client.toggle({ threadId: "thread-a", expectedRevision: saved.revision, stepId: "two", done: true });
    expect(client.currentDismissedNextStep("thread-a", toggled.id, toggled.campaignVersion)).toBe("one");
    const completed = client.toggle({ threadId: "thread-a", expectedRevision: toggled.revision, stepId: "one", done: true });
    expect(client.currentDismissedNextStep("thread-a", completed.id, completed.campaignVersion)).toBeNull();
    client.saveDismissedNextStep({ threadId: "thread-a", planId: completed.id, campaignVersion: completed.campaignVersion, stepId: "two" });
    expect(client.currentDismissedNextStep("thread-a", completed.id, completed.campaignVersion)).toBeNull();
    client.remove({ threadId: "thread-a", expectedRevision: completed.revision });
    expect(client.currentDismissedNextStep("thread-a", completed.id, completed.campaignVersion)).toBeNull();
  });
});
