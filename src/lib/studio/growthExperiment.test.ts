import { describe, expect, it } from "vitest";
import { buildCreatorGrowthOverview, type GrowthCoachAccount, type GrowthCoachInput } from "./growthCoach";
import { growthExperimentStudioPrompt, isGrowthExperimentOutcome, normalizeGrowthExperimentDraft, normalizeGrowthExperimentReflection, suggestGrowthExperiments, type GrowthExperimentRecord } from "./growthExperiment";

const account: GrowthCoachAccount = {
  platform: "instagram", handle: "islandcoffee.hk", ownerVerified: true, syncStatus: "synced", apiSyncedAt: "2026-12-19T09:00:00.000Z",
  followerCount: 1840, engagementRate: 4.8, avgLikes: 78.75, avgComments: 15, postingFrequency: 2.5, contentThemes: ["咖啡"],
  recentPosts: [
    { postedAt: "2026-12-18T02:00:00.000Z", likeCount: 145, commentCount: 41 }, { postedAt: "2026-12-16T02:00:00.000Z", likeCount: 96, commentCount: 18 },
    { postedAt: "2026-12-14T02:00:00.000Z", likeCount: 88, commentCount: 15 }, { postedAt: "2026-12-12T02:00:00.000Z", likeCount: 73, commentCount: 11 },
  ],
};
const review = { missionTitle: "Weekend café reel", status: "approved", qualityRating: 4, reviewerNotes: "Add captions so the reel works without sound. Keep each step short.", reviewedAt: "2026-12-18T04:00:00.000Z", pointsAwarded: 350 };
const input = (overrides: Partial<GrowthCoachInput> = {}): GrowthCoachInput => ({ sample: false, generatedAt: "2026-12-20T09:00:00.000Z", level: "L1", categories: ["咖啡"], accounts: [account], reviews: [review], ...overrides });
const allSuggestions = (overview: ReturnType<typeof buildCreatorGrowthOverview>) => [...suggestGrowthExperiments(overview, "en"), ...suggestGrowthExperiments(overview, "zh-HK")];
const comparisonOverview = (posts: GrowthCoachAccount["recentPosts"]) => buildCreatorGrowthOverview(input({
  accounts: [{ ...account, recentPosts: posts }], reviews: [{ ...review, reviewerNotes: null }],
}));
const sixPosts = (latest: readonly [number, number][], previous: readonly [number, number][]) =>
  [...latest, ...previous].map(([likeCount, commentCount], index) => ({
    postedAt: `2026-12-${String(18 - index).padStart(2, "0")}T02:00:00.000Z`, likeCount, commentCount,
  }));

describe("growth experiment suggestions", () => {
  it("recommends an active reviewer change first, captures deadline urgency and offers measured alternatives", () => {
    const revisions = [{
      workItemTitle: "New drink opening · Reel", roundNumber: 2, decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-20T08:00:00.000Z",
      changes: [{ category: "compliance" as const, text: "Identify the paid partnership clearly and keep the disclosure visible.", required: true, position: 0 }],
    }];
    const overview = buildCreatorGrowthOverview(input({ revisions }));
    const en = suggestGrowthExperiments(overview, "en");
    expect(en.map(item => [item.goal, item.recommended])).toEqual([["reviewer_change", true], ["answer_question", false]]);
    expect(en[0].action).toContain("Update “New drink opening · Reel”");
    expect(en[0].action).toContain("Identify the paid partnership clearly");
    expect(en[0].checkGuidance).toContain("response deadline has passed");
    expect(en[0].checkGuidance).toContain("process goal");
    expect(en[1].measure).toContain("median of 108.5");
    expect(en[1].checkGuidance).toContain("does not prove this action caused the change");
    const zh = suggestGrowthExperiments(overview, "zh-HK");
    expect(zh[0].title).toBe("先處理一項審核修改");
    expect(zh[0].checkGuidance).toContain("回覆期限已過");
    expect(zh[0].action).toContain("New drink opening · Reel");
  });

  it("starts a new creator with one small verification action instead of an ungrounded performance experiment", () => {
    const overview = buildCreatorGrowthOverview(input({ accounts: [], categories: [], reviews: [] }));
    const en = suggestGrowthExperiments(overview, "en");
    expect(en).toHaveLength(1);
    expect(en[0]).toMatchObject({ goal: "verify_social", recommended: true, title: "Verify one social account" });
    expect(en[0].baseline).toContain("0 of 4");
    expect(en[0].action).not.toMatch(/median|likes and comments on the follow-up/i);
  });

  it("builds a baseline when the sample is too small and offers feedback as an alternative", () => {
    const overview = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: account.recentPosts.slice(0, 2) }] }));
    const en = suggestGrowthExperiments(overview, "en");
    expect(en.map(item => item.goal)).toEqual(["build_baseline", "apply_feedback"]);
    // The active profile already has approved proof, so feedback is the next editable alternative.
    expect(en[0]).toMatchObject({ goal: "build_baseline", recommended: true });
  });

  it("uses sponsor gaps and the latest reviewer note as grounded recommendations", () => {
    const profileGap = buildCreatorGrowthOverview(input({ categories: [] }));
    expect(suggestGrowthExperiments(profileGap, "en")[0].goal).toBe("profile_categories");
    const proofGap = buildCreatorGrowthOverview(input({ reviews: [] }));
    const proof = suggestGrowthExperiments(proofGap, "en");
    expect(proof[0].goal).toBe("approved_work");
    expect(proof.find(item => item.goal === "answer_question")?.recommended).toBe(false);
    const allReady = buildCreatorGrowthOverview(input());
    const ready = suggestGrowthExperiments(allReady, "en");
    expect(ready[0].goal).toBe("apply_feedback");
    expect(ready[0].action).toContain("Add captions so the reel works without sound");
    expect(ready[1].goal).toBe("answer_question");
  });

  it("suggests a sync for a connected creator with no usable posts and a single-change test for steady results", () => {
    const noPosts = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [] }] }));
    expect(suggestGrowthExperiments(noPosts, "en")[0].goal).toBe("sync_performance");
    const steady = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [
      { postedAt: null, likeCount: 10, commentCount: 2 }, { postedAt: null, likeCount: 9, commentCount: 3 }, { postedAt: null, likeCount: 8, commentCount: 4 },
    ] }], reviews: [{ ...review, reviewerNotes: null }] }));
    const suggestions = suggestGrowthExperiments(steady, "en");
    expect(suggestions.map(item => item.goal)).toEqual(["clearer_post"]);
    expect(suggestions[0].action).toContain("one small change");
    expect(suggestions[0].checkGuidance).toContain("single change is easier to compare");
  });

  it("turns a higher six-post comparison into a replication experiment with the measured baseline", () => {
    const overview = comparisonOverview(sixPosts([[100, 20], [90, 10], [80, 0]], [[50, 5], [40, 5], [30, 5]]));
    expect(overview.performance.featured?.comparison).toMatchObject({
      latest: { interactions: 100 }, previous: { interactions: 45 },
    });
    const en = suggestGrowthExperiments(overview, "en");
    expect(en.map(item => [item.goal, item.recommended])).toEqual([["comparison_follow_up", true], ["answer_question", false]]);
    expect(en[0]).toMatchObject({ title: "Test whether the recent lift holds" });
    expect(en[0].action).toContain("format and topic close to your latest three");
    expect(en[0].measure).toContain("latest-three median of 100 interactions");
    expect(en[0].baseline).toBe("Latest 3 posts: median 100 interactions. Previous 3: 45.");
    expect(en[0].checkGuidance).toContain("Six posts alone do not show what caused the change");
    expect(en[0].why).toContain("higher median of public interactions");
    const zh = suggestGrowthExperiments(overview, "zh-HK")[0];
    expect(zh).toMatchObject({ goal: "comparison_follow_up", title: "測試近期升幅可否延續" });
    expect(zh.measure).toContain("最近三篇嘅中位數 100 次互動");
    expect(zh.baseline).toContain("之前 3 篇係 45 次");
    expect(zh.checkGuidance).toContain("單靠六篇貼文未能確定原因");
  });

  it("asks for one controlled change after a lower comparison and keeps the existing pattern test on ties", () => {
    const lower = suggestGrowthExperiments(comparisonOverview(
      sixPosts([[40, 5], [30, 5], [20, 5]], [[100, 20], [90, 10], [80, 0]]),
    ), "en");
    expect(lower.map(item => item.goal)).toEqual(["comparison_follow_up", "answer_question"]);
    expect(lower[0]).toMatchObject({ title: "Test one change from your earlier posts" });
    expect(lower[0].action).toContain("Apply only that change to your next post");
    expect(lower[0].baseline).toBe("Latest 3 posts: median 35 interactions. Previous 3: 100.");
    expect(lower[0].checkGuidance).toContain("does not prove the change caused it");
    expect(lower[0].why).toContain("lower median of public interactions");
    const tied = suggestGrowthExperiments(comparisonOverview(
      sixPosts([[120, 0], [80, 0], [60, 0]], [[90, 0], [80, 0], [70, 0]]),
    ), "en");
    expect(tied.map(item => item.goal)).toEqual(["answer_question"]);
  });

  it("keeps an active reviewer change ahead of a comparison and skips comparison direction for stale data", () => {
    const revisions = [{
      workItemTitle: "Reel edit", roundNumber: 1, decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-22T10:00:00.000Z",
      changes: [{ category: "quality" as const, text: "Show the product earlier.", required: true, position: 0 }],
    }];
    const overview = buildCreatorGrowthOverview(input({
      accounts: [{ ...account, recentPosts: sixPosts([[100, 20], [90, 10], [80, 0]], [[50, 5], [40, 5], [30, 5]]) }],
      reviews: [{ ...review, reviewerNotes: null }], revisions,
    }));
    expect(suggestGrowthExperiments(overview, "en").map(item => item.goal)).toEqual(["reviewer_change", "comparison_follow_up", "answer_question"]);
    const stale = buildCreatorGrowthOverview(input({
      generatedAt: "2026-12-25T09:00:00.000Z",
      accounts: [{ ...account, recentPosts: sixPosts([[100, 20], [90, 10], [80, 0]], [[50, 5], [40, 5], [30, 5]]) }],
      reviews: [{ ...review, reviewerNotes: null }],
    }));
    expect(stale.performance.featured?.comparison).toBeUndefined();
    expect(suggestGrowthExperiments(stale, "en").some(item => item.goal === "comparison_follow_up")).toBe(false);
  });

  it("keeps every generated action and explanation inside the editable bounds in both languages", () => {
    const variants = [
      buildCreatorGrowthOverview(input()), buildCreatorGrowthOverview(input({ accounts: [], categories: [], reviews: [] })),
      buildCreatorGrowthOverview(input({ reviews: [] })), buildCreatorGrowthOverview(input({ categories: [] })),
      buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: account.recentPosts.slice(0, 1) }] })),
      buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [{ postedAt: null, likeCount: 10, commentCount: 2 }, { postedAt: null, likeCount: 9, commentCount: 3 }, { postedAt: null, likeCount: 8, commentCount: 4 }] }], reviews: [] })),
      comparisonOverview(sixPosts([[100, 20], [90, 10], [80, 0]], [[50, 5], [40, 5], [30, 5]])),
      comparisonOverview(sixPosts([[40, 5], [30, 5], [20, 5]], [[100, 20], [90, 10], [80, 0]])),
    ];
    for (const overview of variants) for (const suggestion of allSuggestions(overview)) {
      expect(Array.from(suggestion.title).length).toBeLessThanOrEqual(80);
      expect(Array.from(suggestion.action).length).toBeLessThanOrEqual(280);
      expect(Array.from(suggestion.measure).length).toBeLessThanOrEqual(240);
      expect(Array.from(suggestion.baseline).length).toBeLessThanOrEqual(240);
      expect(Array.from(suggestion.checkGuidance).length).toBeLessThanOrEqual(280);
      expect(suggestion.action.trim().length).toBeGreaterThan(20);
      expect(normalizeGrowthExperimentDraft(suggestion)).not.toBeNull();
    }
  });

  it("rejects incomplete edits and does not trust extra outcome or model fields", () => {
    const valid = suggestGrowthExperiments(buildCreatorGrowthOverview(input()), "en")[0];
    expect(normalizeGrowthExperimentDraft({ ...valid, action: "  Edited action\u0000 for my audience.  ", outcome: "better", provider: "ignore" })).toEqual({
      goal: valid.goal, title: valid.title, action: "Edited action for my audience.", measure: valid.measure, baseline: valid.baseline, checkGuidance: valid.checkGuidance,
    });
    expect(normalizeGrowthExperimentDraft({ ...valid, action: "   " })).toBeNull();
    expect(normalizeGrowthExperimentDraft({ ...valid, goal: "go_viral" })).toBeNull();
    expect(normalizeGrowthExperimentDraft(null)).toBeNull();
    expect(isGrowthExperimentOutcome("better")).toBe(true);
    expect(isGrowthExperimentOutcome("guaranteed")).toBe(false);
  });

  it("normalizes an optional reflection to a bounded plain-text note", () => {
    expect(normalizeGrowthExperimentReflection("  More viewers asked about the pour-over.\u0000  ")).toBe("More viewers asked about the pour-over.");
    expect(normalizeGrowthExperimentReflection("   \n\t  ")).toBeNull();
    expect(normalizeGrowthExperimentReflection(null)).toBeNull();
    expect(normalizeGrowthExperimentReflection(42)).toBeNull();
    expect(Array.from(normalizeGrowthExperimentReflection("字".repeat(300)) ?? [])).toHaveLength(180);
  });
  it("builds a grounded editable Studio handoff in both languages without sending it", () => {
    const suggestion = suggestGrowthExperiments(buildCreatorGrowthOverview(input()), "en")[0];
    const experiment: GrowthExperimentRecord = {
      goal: suggestion.goal, title: suggestion.title, action: suggestion.action, measure: suggestion.measure,
      baseline: suggestion.baseline, checkGuidance: suggestion.checkGuidance, id: "experiment-1", status: "active",
      confirmedAt: "2026-12-21T09:00:00.000Z", completedAt: null, outcome: null, reflection: null,
    };
    const en = growthExperimentStudioPrompt(experiment, "en");
    expect(en).toContain("Suggest one small next step I can take now.");
    expect(en).toContain(`Experiment: ${experiment.action}`);
    expect(en).toContain(`What to compare: ${experiment.measure}`);
    expect(en).toContain(`Starting point: ${experiment.baseline}`);
    expect(en).toContain(`Check guidance: ${experiment.checkGuidance}`);
    expect(en.length).toBeLessThan(4000);
    const zh = growthExperimentStudioPrompt(experiment, "zh-HK");
    expect(zh).toContain("建議我而家可以做嘅一個小步驟");
    expect(zh).toContain(`實驗：${experiment.action}`);
    expect(zh).toContain(`比較方法：${experiment.measure}`);
    expect(zh).toContain(`起點：${experiment.baseline}`);
    expect(zh).toContain(`檢查提示：${experiment.checkGuidance}`);
    expect(zh.length).toBeLessThan(4000);
  });
});
