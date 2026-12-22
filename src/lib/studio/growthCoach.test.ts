import { describe, expect, it } from "vitest";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import {
  buildCreatorGrowthOverview,
  detectGrowthCoachTopic,
  growthCoachCopy,
  growthPerformanceFreshness,
  growthRevisionDeadlineState,
  type GrowthCoachAccount,
  type GrowthCoachInput,
  type GrowthCoachReview,
  type GrowthCoachRevisionCategory,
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
  it("compares the newest three posts with the preceding three by date, not provider order", () => {
    const posts = [...account.recentPosts].reverse();
    const overview = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: posts }] }));
    expect(overview.performance.featured?.comparison).toEqual({
      statistic: "median_per_post", postsPerGroup: 3,
      latest: { start: "2026-12-14", end: "2026-12-18", likes: 96, comments: 18, interactions: 114 },
      previous: { start: "2026-12-07", end: "2026-12-12", likes: 70, comments: 11, interactions: 82 },
    });
    expect(overview.performance.featured?.medianInteractions).toBe(83);
    expect(posts[0].likeCount).toBe(42);
  });

  it("takes the median after adding each post's counts and uses Hong Kong calendar days", () => {
    const recentPosts = account.recentPosts.slice(0, 6).map((post, i) => ({
      postedAt: i === 0 ? "2026-12-18T20:30:00Z" : post.postedAt,
      likeCount: [70, 0, 2, 0, 0, 0][i], commentCount: [0, 80, 3, 0, 0, 0][i],
    }));
    const overview = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts }] }));
    expect(overview.performance.featured?.comparison).toMatchObject({
      latest: { end: "2026-12-19", likes: 2, comments: 3, interactions: 70 },
      previous: { likes: 0, comments: 0, interactions: 0 },
    });
  });

  it("does not silently fill gaps with older posts or pool accounts for a comparison", () => {
    const short = { ...account, recentPosts: account.recentPosts.slice(0, 5) };
    const mixed = buildCreatorGrowthOverview(input({ accounts: [short, { ...short, handle: "second" }] }));
    expect(mixed.performance.featured?.comparison).toBeUndefined();
    for (const patch of [{ postedAt: null }, { postedAt: "2026-12-21T00:00:00Z" },
      { postedAt: account.recentPosts[1].postedAt }, { commentCount: null }, { likeCount: -1 }]) {
      const recentPosts = [{ ...account.recentPosts[0], ...patch }, ...account.recentPosts.slice(1)];
      const overview = buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts }] }));
      expect(overview.performance.featured?.comparison).toBeUndefined();
    }
    const stale = buildCreatorGrowthOverview(input({ generatedAt: "2026-12-25T09:00:00Z" }));
    expect(stale.performance.featured?.comparison).toBeUndefined();
    expect(stale.performance.featured?.topPost.interactions).toBe(186);
    const failed = buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "failed" }] }));
    expect(failed.performance.featured?.comparison).toBeUndefined();
  });

  it("turns recent visible likes and comments into a bounded comparison with honest metrics", () => {
    const overview = buildCreatorGrowthOverview(input());
    expect(overview.performance).toMatchObject({
      state: "pattern", accountsConnected: 1,
      featured: {
        handle: "islandcoffee.hk", syncedAt: "2026-12-19T09:00:00.000Z", sampleSize: 8,
        topPost: { likes: 145, comments: 41, interactions: 186 }, medianInteractions: 83,
      },
    });
    expect(overview.sponsor).toMatchObject({ categories: ["Coffee", "Lifestyle"], completed: 4, total: 4, focus: null });
    expect(overview.signals).toEqual({ state: "unavailable" });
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
  it("labels fresh snapshots with their age and a calm next-sync reminder", () => {
    const fresh = buildCreatorGrowthOverview(input());
    expect(growthPerformanceFreshness(fresh)).toEqual({ state: "fresh", ageHours: 24 });
    const en = growthCoachCopy(fresh, "en").performance;
    expect(en.headline).not.toMatch(/^Stale snapshot/);
    expect(en.answer).toContain("**Snapshot freshness**\nFresh.");
    expect(en.answer).toContain("2026-12-19, about 24 hours old");
    expect(en.answer).toContain("Check again after your next post or in a few days.");
    const zh = growthCoachCopy(fresh, "zh-HK").performance;
    expect(zh.answer).toContain("**快照新鮮度**\n新鮮。");
    expect(zh.answer).toContain("約 24 小時前");
    expect(zh.answer).toContain("發佈下一篇內容或者過幾日後再同步");
  });

  it("marks failed, rate-limited, pending and old snapshots stale with specific sync guidance", () => {
    const failed = buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "failed" }] }));
    expect(growthPerformanceFreshness(failed)).toEqual({ state: "stale", ageHours: 24 });
    const en = growthCoachCopy(failed, "en").performance;
    expect(en.headline).toMatch(/^Stale snapshot · /);
    expect(en.answer).toContain("The last refresh state is failed");
    expect(en.answer).toContain("2026-12-19, about 24 hours old");
    expect(en.answer).toContain("Retry the sync before comparing new posts.");
    const zh = growthCoachCopy(failed, "zh-HK").performance;
    expect(zh.headline).toMatch(/^快照已過時 · /);
    expect(zh.answer).toContain("最後一次成功同步");
    expect(zh.answer).toContain("最新一次同步失敗");
    const limited = buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "rate_limited" }] }));
    expect(growthCoachCopy(limited, "en").performance.answer).toContain("Wait for the limit to reset before retrying.");
    const pending = buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "pending" }] }));
    expect(growthCoachCopy(pending, "zh-HK").performance.answer).toContain("最新一次更新仲喺處理中");
    const old = buildCreatorGrowthOverview(input({ generatedAt: "2026-12-24T09:00:00.000Z" }));
    expect(growthPerformanceFreshness(old)).toEqual({ state: "stale", ageHours: 120 });
    expect(growthCoachCopy(old, "en").performance.answer).toContain("This snapshot is over three days old. Sync again before comparing new posts.");
    expect(growthCoachCopy(old, "zh-HK").performance.headline).toMatch(/^快照已過時 · /);
    const futureSync = buildCreatorGrowthOverview(input({ generatedAt: "2026-12-19T08:50:00.000Z" }));
    expect(growthPerformanceFreshness(futureSync)).toEqual({ state: "stale", ageHours: 0 });
    expect(growthCoachCopy(futureSync, "en").performance.answer).toContain("stored sync time is later than this snapshot");
    expect(growthCoachCopy(futureSync, "en").performance.answer).not.toContain("over three days old");
    expect(growthCoachCopy(futureSync, "zh-HK").performance.answer).toContain("同步時間遲過呢個快照");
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
    expect(growthCoachCopy(noPosts, "en").performance.headline).toMatch(/sync/i);
    expect(growthCoachCopy(noPosts, "zh-HK").performance.headline).toMatch(/同步/);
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

  it("prioritizes bounded reviewer-requested changes and keeps real feedback text untranslated", () => {
    const revisions = [{
      workItemTitle: "  Reel\u0000 edit  ", roundNumber: 2, decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-21T20:00:00.000Z",
      changes: [
        { category: "quality" as const, text: "  Add captions\u0000 before export  ", required: false, position: 2 },
        { category: "compliance" as const, text: "Disclose the paid partnership clearly.", required: true, position: 0 },
        { category: "made-up" as GrowthCoachRevisionCategory, text: "Show the full product.", required: true, position: 1 },
        { category: "other" as const, text: "   ", required: true, position: 1 },
      ],
    }];
    const overview = buildCreatorGrowthOverview(input({ revisions }));
    expect(overview.feedback.state).toBe("revision");
    expect(overview.feedback.revisions).toEqual([{
      workItemTitle: "Reel edit", roundNumber: 2, decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-21T20:00:00.000Z",
      changes: [
        { category: "compliance", text: "Disclose the paid partnership clearly.", required: true, position: 0 },
        { category: "other", text: "Show the full product.", required: true, position: 1 },
        { category: "quality", text: "Add captions before export", required: false, position: 2 },
      ],
    }]);
    const en = growthCoachCopy(overview, "en").feedback;
    expect(en.headline).toContain("3 requested changes before resubmitting");
    expect(en.answer).toContain("Changes requested before resubmission");
    expect(en.answer).toContain("Compliance** · Disclose the paid partnership clearly.");
    expect(en.answer).toContain("Add captions before export · optional");
    expect(en.answer).toContain("reply by 2026-12-22");
    expect(en.answer).toContain("I have not inferred extra themes or hidden requirements");
    expect(en.answer).toContain("Earlier reviewed feedback");
    expect(en.answer.match(/\*\*Next step\*\*/g)).toHaveLength(1);
    expect(en.answer).not.toContain("Turn the latest note into a short checklist");
    const zh = growthCoachCopy(overview, "zh-HK").feedback;
    expect(zh.headline).toContain("再次提交前要先處理 3 項修改");
    expect(zh.answer).toContain("合規與披露");
    expect(zh.answer).toContain("Add captions before export · 可選");
    expect(zh.answer).toContain("回覆期限 2026-12-22");
    expect(zh.answer.match(/\*\*下一步\*\*/g)).toHaveLength(1);
    const onlyRevision = buildCreatorGrowthOverview(input({ reviews: [], revisions }));
    expect(onlyRevision.feedback.state).toBe("revision");
    expect(growthCoachCopy(onlyRevision, "en").feedback.answer).toContain("No earlier written review feedback is available yet.");
  });
  it("classifies overdue, today and tomorrow deadlines in Hong Kong time and summarizes across work items", () => {
    const generatedAt = "2026-12-20T09:00:00.000Z";
    expect(growthRevisionDeadlineState(generatedAt, "2026-12-20T08:59:59.000Z")).toBe("overdue");
    expect(growthRevisionDeadlineState(generatedAt, "2026-12-20T10:00:00.000Z")).toBe("due_today");
    expect(growthRevisionDeadlineState(generatedAt, "2026-12-20T16:30:00.000Z")).toBe("due_tomorrow");
    expect(growthRevisionDeadlineState(generatedAt, "2026-12-22T10:00:00.000Z")).toBe("upcoming");
    expect(growthRevisionDeadlineState(generatedAt, null)).toBe("unknown");
    const revision = (workItemTitle: string, responseDeadline: string) => ({
      workItemTitle, roundNumber: 1, decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline,
      changes: [{ category: "format" as const, text: "Use the required format.", required: true, position: 0 }],
    });
    const overview = buildCreatorGrowthOverview(input({ generatedAt, revisions: [
      revision("Late reel", "2026-12-20T08:00:00.000Z"), revision("Today carousel", "2026-12-20T10:00:00.000Z"), revision("Tomorrow story", "2026-12-20T16:30:00.000Z"),
    ] }));
    const en = growthCoachCopy(overview, "en").feedback;
    expect(en.headline).toBe("3 requested changes across 3 work items");
    expect(en.answer).toContain("reply was due 2026-12-20 · overdue");
    expect(en.answer).toContain("due today · 2026-12-20");
    expect(en.answer).toContain("due tomorrow · 2026-12-21");
    const zh = growthCoachCopy(overview, "zh-HK").feedback;
    expect(zh.headline).toBe("3 項修改 · 涉及 3 個工作項目");
    expect(zh.answer).toContain("回覆期限 2026-12-20 · 已逾期");
    expect(zh.answer).toContain("今日截止 · 2026-12-20");
    expect(zh.answer).toContain("明日截止 · 2026-12-21");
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

  it("formats only source-qualified sample signals with explicit metrics, freshness and an offline boundary", () => {
    const overview = createSampleGrowthOverview();
    expect(overview.signals.state).toBe("available");
    if (overview.signals.state !== "available") throw new Error("sample signals unavailable");
    expect(overview.signals.items.filter(item => item.locale === "zh-HK").map(item => [item.kind, item.label, item.measure.name])).toEqual([
      ["topic", "週末咖啡店探店", "mention_count"], ["keyword", "手沖咖啡", "search_volume"], ["question", "香港有邊間安靜嘅手沖咖啡店？", "mention_count"],
    ]);
    const zh = growthCoachCopy(overview, "zh-HK").signals;
    expect(zh.headline).toContain("離線示例");
    expect(zh.headline).toContain("3 個相符訊號");
    expect(zh.answer).toContain("880 次搜尋");
    expect(zh.answer).toContain("128 次提及");
    expect(zh.answer).toContain("走勢上升");
    expect(zh.answer).toContain("2026-12-14 → 2026-12-20");
    expect(zh.answer).toContain("Adfocate offline sample");
    expect(zh.answer).toContain("提及次數唔等於搜尋量");
    expect(zh.answer).toContain("唔係即時市場數據");
    expect(zh.answer.split("\n").find(line => line.includes("手沖咖啡"))).not.toContain("走勢");
    const en = growthCoachCopy(overview, "en").signals;
    expect(en.headline).toContain("Offline sample");
    expect(en.answer).toContain("880 searches");
    expect(en.answer).toContain("128 mentions");
    expect(en.answer).toContain("rising");
    expect(en.answer).toContain("Audience question");
    expect(en.answer).toContain("Mention counts are not search volume");
    expect(en.answer).toContain("not live market data");
    expect(en.answer.split("\n").find(line => line.includes("pour-over coffee"))).not.toContain("rising");
  });

  it("keeps relative-interest, rank and stale-only coverage honest", () => {
    const observation = (measure: Record<string, unknown>, observedAt = "2026-12-20T08:15:00.000Z") => ({
      kind: "keyword", label: "pour-over coffee", locale: "en-HK", region: "HK",
      windowStart: "2026-12-14T00:00:00.000Z", windowEnd: "2026-12-20T08:00:00.000Z", observedAt,
      source: { provider: "Approved sample", dataset: "hk-coffee", query: "coffee Hong Kong", url: null }, measure,
      direction: measure.name === "relative_interest" ? "falling" : null, sampleSize: null, topics: ["coffee"], limitation: null,
    });
    const profile = { locale: "en-HK" as const, region: "HK", interests: ["coffee"] };
    const relative = growthCoachCopy(buildCreatorGrowthOverview(input({ signals: { observations: [observation({ name: "relative_interest", value: 72.5, unit: "index" })], audiences: [profile] } })), "en").signals.answer;
    expect(relative).toContain("72.5/100 relative interest");
    expect(relative).toContain("falling");
    expect(relative).not.toContain("searches");
    const ranked = growthCoachCopy(buildCreatorGrowthOverview(input({ signals: { observations: [observation({ name: "rank", value: 6, unit: "position" })], audiences: [profile] } })), "en").signals.answer;
    expect(ranked).toContain("rank 6");
    expect(ranked).not.toContain("mentions");
    const oldObservation = observation({ name: "mention_count", value: 8, unit: "mentions" }, "2026-12-10T08:15:00.000Z");    const stale = buildCreatorGrowthOverview(input({ signals: { observations: [{ ...oldObservation, windowStart: "2026-12-03T00:00:00.000Z", windowEnd: "2026-12-09T08:00:00.000Z" }], audiences: [profile] } }));
    expect(stale.signals).toMatchObject({ state: "available", items: [{ stale: true }] });
    expect(growthCoachCopy(stale, "en").signals.answer).toContain("No fresh, source-qualified signals");
    expect(growthCoachCopy(stale, "en").signals.answer).toContain("will not fill the gap with generic hashtags");
  });
  it("recognizes the four growth questions in both languages", () => {
    expect(detectGrowthCoachTopic("我最近邊啲內容表現最好？")).toBe("performance");
    expect(detectGrowthCoachTopic("What's working in my recent content?")).toBe("performance");
    expect(detectGrowthCoachTopic("品牌給我咩評語？我應該改善邊一點？")).toBe("feedback");
    expect(detectGrowthCoachTopic("What feedback have brands given me, and what should I improve?")).toBe("feedback");
    expect(detectGrowthCoachTopic("我準備好接品牌贊助未？下一步應該做咩？")).toBe("sponsor");
    expect(detectGrowthCoachTopic("How ready am I for a brand sponsorship, and what should I do next?")).toBe("sponsor");
    expect(detectGrowthCoachTopic("而家有咩趨勢、熱門話題同關鍵字值得我試？")).toBe("signals");
    expect(detectGrowthCoachTopic("Which trends, topics and keywords are worth testing for me right now?")).toBe("signals");
    expect(detectGrowthCoachTopic("幫我寫一篇咖啡店文案")).toBeNull();
  });
});
