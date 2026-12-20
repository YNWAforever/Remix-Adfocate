import { describe, expect, it } from "vitest";
import {
  buildCreatorGrowthOverview,
  detectGrowthCoachTopic,
  growthCoachCopy,
  type GrowthCoachAccount,
  type GrowthCoachInput,
  type GrowthCoachReview,
} from "./growthCoach";

const account: GrowthCoachAccount = {
  platform: "instagram", handle: "@islandcoffee.hk", ownerVerified: true, syncStatus: "synced",
  apiSyncedAt: "2026-12-19T09:00:00.000Z", followerCount: 1840, engagementRate: 4.8,
  avgLikes: 78.75, avgComments: 15, postingFrequency: 2.5, contentThemes: ["café"],
  recentPosts: [
    { postedAt: "2026-12-18T02:00:00.000Z", likeCount: 145, commentCount: 41 },
    { postedAt: "2026-12-16T02:00:00.000Z", likeCount: 96, commentCount: 18 },
    { postedAt: "2026-12-14T02:00:00.000Z", likeCount: 88, commentCount: 15 },
    { postedAt: "2026-12-12T02:00:00.000Z", likeCount: 73, commentCount: 11 },
    { postedAt: "2026-12-09T02:00:00.000Z", likeCount: 70, commentCount: 12 },
    { postedAt: "2026-12-07T02:00:00.000Z", likeCount: 61, commentCount: 9 },
    { postedAt: "2026-12-04T02:00:00.000Z", likeCount: 55, commentCount: 8 },
    { postedAt: "2026-12-01T02:00:00.000Z", likeCount: 42, commentCount: 6 },
  ],
};
const review: GrowthCoachReview = {
  missionTitle: "Weekend café reel", status: "approved", qualityRating: 5,
  reviewerNotes: "Opening was clear. Add the menu price only after it is confirmed.",
  reviewedAt: "2026-12-16T04:00:00.000Z", pointsAwarded: 400,
};
const input = (overrides: Partial<GrowthCoachInput> = {}): GrowthCoachInput => ({
  sample: false, generatedAt: "2026-12-20T09:00:00.000Z", level: "L1",
  categories: ["Coffee", "Lifestyle"], accounts: [account], reviews: [review], ...overrides,
});

describe("creator growth overview", () => {
  it("turns recent visible likes and comments into a bounded comparison with honest metrics", () => {
    const overview = buildCreatorGrowthOverview(input());
    expect(overview.performance).toMatchObject({
      state: "pattern", accountsConnected: 1,
      featured: {
        handle: "islandcoffee.hk", syncedAt: "2026-12-19T09:00:00.000Z", sampleSize: 8,
        topPost: { likes: 145, comments: 41, interactions: 186 }, medianInteractions: 83,
      },
    });
    expect(overview.sponsor).toMatchObject({ completed: 4, total: 4, focus: null });
    const zh = growthCoachCopy(overview, "zh-HK").performance;
    expect(zh.headline).toContain("186");
    expect(zh.answer).toContain("@islandcoffee.hk");
    expect(zh.answer).toContain("83 次公開互動");
    expect(zh.answer).toContain("未提供觀看次數、分享或珍藏");
    const en = growthCoachCopy(overview, "en").performance;
    expect(en.answer).toContain("145 likes and 41 comments");
    expect(en.answer).toContain("does not include views, shares or saves");
  });

  it("reports limited samples and steady results without inventing a standout post", () => {
    const limited = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: account.recentPosts.slice(0, 2) }] }));
    expect(limited.performance).toMatchObject({ state: "limited", featured: { sampleSize: 2 } });
    expect(growthCoachCopy(limited, "en").performance.answer).toContain("at least three recent posts");
    const steady = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [
      { postedAt: null, likeCount: 10, commentCount: 2 }, { postedAt: null, likeCount: 9, commentCount: 3 },
      { postedAt: null, likeCount: 8, commentCount: 4 }, { postedAt: null, likeCount: 8, commentCount: 4 },
    ] }] }));
    expect(steady.performance).toMatchObject({ state: "steady", featured: { topPost: { interactions: 12 }, medianInteractions: 12 } });
    expect(growthCoachCopy(steady, "zh-HK").performance.headline).toContain("互動表現接近");
  });
  it("states when figures come from an earlier successful snapshot after a failed refresh", () => {
    const stale = buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "failed" }] }));
    expect(growthCoachCopy(stale, "en").performance.answer).toContain("last refresh state is failed");
    expect(growthCoachCopy(stale, "en").performance.answer).toContain("2026-12-19");
    expect(growthCoachCopy(stale, "zh-HK").performance.answer).toContain("最後一次成功同步");
  });

  it("keeps missing metrics unknown and distinguishes no account from unsynced data", () => {
    const missing = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [
      { postedAt: null, likeCount: null, commentCount: 40 }, { postedAt: null, likeCount: 20, commentCount: null },
      { postedAt: null, likeCount: 15, commentCount: 1 }, { postedAt: null, likeCount: 10, commentCount: 2 },
    ] }] }));
    expect(missing.performance).toMatchObject({ state: "limited", featured: { sampleSize: 2 } });
    const noPosts = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: [] }] }));
    expect(noPosts.performance).toMatchObject({ state: "unavailable", accountsConnected: 1, featured: null });
    expect(growthCoachCopy(noPosts, "en").performance.answer).toContain("connected");
    const none = buildCreatorGrowthOverview(input({ accounts: [] }));
    expect(none.performance.accountsConnected).toBe(0);
    expect(growthCoachCopy(none, "zh-HK").performance.answer).toContain("仲未連接社群帳號");
    expect(growthCoachCopy(none, "en").performance.answer).not.toMatch(/\bviews[: ]+\d/i);
  });

  it("summarizes reviewed mission feedback and average only valid approved ratings", () => {
    const overview = buildCreatorGrowthOverview(input({ reviews: [
      { ...review, reviewerNotes: "  <script>\nKeep captions on screen.  ", qualityRating: 4, reviewedAt: "2026-12-18T04:00:00.000Z" },
      review,
      { ...review, missionTitle: "Skincare unboxing", status: "rejected", qualityRating: 5,
        reviewerNotes: "Identify the paid partnership clearly.", reviewedAt: "2026-11-28T04:00:00.000Z", pointsAwarded: 0 },
      { ...review, status: "submitted", reviewerNotes: "Not reviewed yet", reviewedAt: null },
    ] }));
    expect(overview.feedback).toMatchObject({
      state: "available", totalReviewed: 3, approved: 2, rejected: 1, averageRating: 4.5,
      latest: { missionTitle: "Weekend café reel", status: "approved", rating: 4, note: "<script> Keep captions on screen.", reviewedAt: "2026-12-18T04:00:00.000Z" },
    });
    expect(growthCoachCopy(overview, "en").feedback.answer).toContain("Reviewed 3 submissions, with 2 approved and 1 not approved");
    expect(growthCoachCopy(overview, "zh-HK").feedback.answer).toContain("平均分係 4.5/5");
    expect(growthCoachCopy(overview, "en").feedback.answer).not.toContain("Rating 5/5.");
  });

  it("derives readiness from identity, categories, approved work and sample size without claiming eligibility", () => {
    const notVerified = buildCreatorGrowthOverview(input({ accounts: [{ ...account, ownerVerified: false }] }));
    expect(notVerified.sponsor).toMatchObject({ completed: 3, total: 4, focus: "social" });
    expect(growthCoachCopy(notVerified, "en").sponsor.answer).toContain("does not decide mission eligibility");
    const fresh = buildCreatorGrowthOverview(input({ accounts: [], categories: [], reviews: [] }));
    expect(fresh.sponsor.checks.map(check => [check.id, check.done])).toEqual([
      ["social", false], ["profile", false], ["proof", false], ["performance", false],
    ]);
    expect(growthCoachCopy(fresh, "zh-HK").sponsor.answer).toContain("唔保證品牌");
  });

  it("recognizes the three growth questions in both languages", () => {
    expect(detectGrowthCoachTopic("我最近邊啲內容表現最好？")).toBe("performance");
    expect(detectGrowthCoachTopic("What's working in my recent content?")).toBe("performance");
    expect(detectGrowthCoachTopic("品牌給我咩評語？我應該改善邊一點？")).toBe("feedback");
    expect(detectGrowthCoachTopic("What feedback have brands given me, and what should I improve?")).toBe("feedback");
    expect(detectGrowthCoachTopic("我準備好接品牌贊助未？下一步應該做咩？")).toBe("sponsor");
    expect(detectGrowthCoachTopic("How ready am I for a brand sponsorship, and what should I do next?")).toBe("sponsor");
    expect(detectGrowthCoachTopic("幫我寫一篇咖啡店文案")).toBeNull();
  });
});
