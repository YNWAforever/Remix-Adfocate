import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import type { GrowthExperimentDraft } from "@/lib/studio/growthExperiment";
import { createReviewGrowthExperimentClient } from "./growthExperiment";

const draft = (action = "Publish one follow-up answering a real viewer question this week."): GrowthExperimentDraft => ({
  goal: "answer_question", title: "Answer one question", action, measure: "Compare visible likes and comments with the recent median.",
  baseline: "Median 83 interactions across 8 recent posts.", checkGuidance: "Check after 3 to 7 days.",
});
async function codeOf(promise: Promise<unknown>) {
  try { await promise; return null; } catch (error) { return error instanceof ApiError ? error.code : "unknown"; }
}

describe("review growth experiment client", () => {
  it("starts empty and saves only after confirm with one active experiment per brand", async () => {
    const client = createReviewGrowthExperimentClient();
    expect(await client.read(null)).toEqual({ active: null, history: [] });
    const confirmed = await client.confirm({ brandId: null, requestId: "request-0001", draft: draft() });
    expect(confirmed.active).toMatchObject({ status: "active", goal: "answer_question", outcome: null, completedAt: null });
    expect(confirmed.history).toEqual([]);
    expect(await codeOf(client.confirm({ brandId: null, requestId: "request-0002", draft: draft("Another action for my audience.") }))).toBe("ACTIVE_GROWTH_EXPERIMENT");
    expect((await client.read("brand-b")).active).toBeNull();
  });

  it("replays an identical request without creating a second experiment and rejects a changed retry", async () => {
    const client = createReviewGrowthExperimentClient();
    const first = await client.confirm({ brandId: "brand-a", requestId: "request-replay", draft: draft() });
    const replay = await client.confirm({ brandId: "brand-a", requestId: "request-replay", draft: draft() });
    expect(replay.active?.id).toBe(first.active?.id);
    expect(await codeOf(client.confirm({ brandId: "brand-a", requestId: "request-replay", draft: draft("Changed action") }))).toBe("GROWTH_EXPERIMENT_REQUEST_MISMATCH");
    expect(await codeOf(client.confirm({ brandId: "brand-b", requestId: "request-replay", draft: draft() }))).toBe("GROWTH_EXPERIMENT_REQUEST_MISMATCH");
  });

  it("records an explicit outcome, moves the result into bounded history and allows another experiment", async () => {
    const client = createReviewGrowthExperimentClient();
    const active = (await client.confirm({ brandId: "brand-a", requestId: "request-first", draft: draft() })).active!;
    expect(await codeOf(client.complete({ brandId: "brand-a", id: active.id, outcome: "guaranteed" as never }))).toBe("INVALID_GROWTH_EXPERIMENT_OUTCOME");
    expect(await codeOf(client.complete({ brandId: "brand-b", id: active.id, outcome: "better" }))).toBe("GROWTH_EXPERIMENT_NOT_FOUND");
    const completed = await client.complete({ brandId: "brand-a", id: active.id, outcome: "better" });
    expect(completed.active).toBeNull();
    expect(completed.history).toHaveLength(1);
    expect(completed.history[0]).toMatchObject({ id: active.id, status: "completed", outcome: "better", action: draft().action });
    expect(completed.history[0].completedAt).toBeTruthy();
    for (let index = 0; index < 6; index += 1) {
      const next = (await client.confirm({ brandId: "brand-a", requestId: `request-next-${index}`, draft: draft(`Action number ${index} for my audience.`) })).active!;
      await client.complete({ brandId: "brand-a", id: next.id, outcome: "similar" });
    }
    const bounded = await client.read("brand-a");
    expect(bounded.history).toHaveLength(5);
    expect(bounded.history[0].action).toBe("Action number 5 for my audience.");
  });

  it("rejects incomplete edits before any state changes", async () => {
    const client = createReviewGrowthExperimentClient();
    expect(await codeOf(client.confirm({ brandId: null, requestId: "request-invalid", draft: { ...draft(), action: "   " } }))).toBe("INVALID_GROWTH_EXPERIMENT");
    expect((await client.read(null)).active).toBeNull();
  });
});