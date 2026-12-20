import { describe, expect, it } from "vitest";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { buildCreatorGrowthOverview, type GrowthCoachAccount, type GrowthCoachInput } from "./growthCoach";
import { buildSponsorKit } from "./sponsorKit";

const account: GrowthCoachAccount = {
  platform: "instagram", handle: "islandcoffee.hk", ownerVerified: true, syncStatus: "synced", apiSyncedAt: "2026-12-19T09:00:00.000Z",
  followerCount: 1840, engagementRate: 4.8, avgLikes: 78.75, avgComments: 15, postingFrequency: 2.5, contentThemes: ["咖啡"],
  recentPosts: [
    { postedAt: "2026-12-18T02:00:00.000Z", likeCount: 145, commentCount: 41 }, { postedAt: "2026-12-16T02:00:00.000Z", likeCount: 96, commentCount: 18 },
    { postedAt: "2026-12-14T02:00:00.000Z", likeCount: 88, commentCount: 15 }, { postedAt: "2026-12-12T02:00:00.000Z", likeCount: 73, commentCount: 11 },
  ],
};
const review = { missionTitle: "Weekend café reel", status: "approved", qualityRating: 5, reviewerNotes: "PRIVATE_REVIEW_NOTE", reviewedAt: "2026-12-18T04:00:00.000Z", pointsAwarded: 350 };
const input = (overrides: Partial<GrowthCoachInput> = {}): GrowthCoachInput => ({ sample: false, generatedAt: "2026-12-20T09:00:00.000Z", level: "L1", categories: ["Coffee", "Lifestyle"], accounts: [account], reviews: [review], ...overrides });

describe("evidence-backed Sponsor Kit", () => {
  it("builds an English introduction from all four verified evidence groups without quoting private reviewer notes", () => {
    const kit = buildSponsorKit(buildCreatorGrowthOverview(input()), "en");
    expect(kit.shareReady).toBe(true);
    expect(kit.concerns).toEqual([]);
    expect(kit.evidence.map(item => [item.id, item.state])).toEqual([["social", "ready"], ["categories", "ready"], ["missions", "ready"], ["performance", "ready"]]);
    expect(kit.evidence[0].detail).toContain("Verified Instagram account @islandcoffee.hk");
    expect(kit.intro).toContain("I create content about Coffee, Lifestyle.");
    expect(kit.intro).toContain("My verified Instagram account is @islandcoffee.hk.");
    expect(kit.intro).toContain("1 approved brand mission, with an average approved quality rating of 5/5");
    expect(kit.intro).toContain("Across 4 recent posts with visible likes and comments, my median is 108.5 public interactions and my highest post has 186.");
    expect(kit.intro).toContain("visible likes and comments only");
    expect(kit.intro).not.toContain("PRIVATE_REVIEW_NOTE");
    expect(kit.intro).not.toMatch(/reach|views|guaranteed sponsorship/i);
    expect(kit.disclaimer).toContain("Brands still decide");
    expect(kit.disclaimer).toContain("does not guarantee selection");
  });

  it("omits an unverified account and marks the otherwise useful sample kit as not yet share-ready", () => {
    const kit = buildSponsorKit(createSampleGrowthOverview(), "zh-HK");
    expect(kit.shareReady).toBe(false);
    expect(kit.concerns).toEqual([expect.objectContaining({ id: "social", state: "missing" })]);
    expect(kit.intro).toContain("我主要創作咖啡、生活內容。");
    expect(kit.intro).toContain("我有 2 次已通過品牌任務");
    expect(kit.intro).toContain("平均分係 4.5/5");
    expect(kit.intro).toContain("中位數係 83 次");
    expect(kit.intro).toContain("最高一篇有 186 次");
    expect(kit.intro).not.toContain("islandcoffee.hk");
    expect(kit.intro).not.toContain("已經驗證");
    expect(kit.evidence.find(item => item.id === "categories")?.detail).toBe("咖啡、生活");
    expect(kit.disclaimer).toContain("唔保證獲選");
  });

  it("excludes stale and limited performance figures from the editable claims", () => {
    const stale = buildSponsorKit(buildCreatorGrowthOverview(input({ accounts: [{ ...account, syncStatus: "failed" }] })), "en");
    expect(stale.shareReady).toBe(false);
    expect(stale.evidence.find(item => item.id === "performance")).toMatchObject({ state: "stale" });
    expect(stale.evidence.find(item => item.id === "performance")?.detail).toContain("Sync again");
    expect(stale.intro).not.toContain("median is");
    expect(stale.intro).not.toContain("highest post has 186");
    const limited = buildSponsorKit(buildCreatorGrowthOverview(input({ accounts: [{ ...account, recentPosts: account.recentPosts.slice(0, 2) }] })), "zh-HK");
    expect(limited.evidence.find(item => item.id === "performance")).toMatchObject({ state: "missing" });
    expect(limited.intro).not.toContain("中位數");
    expect(limited.intro).not.toContain("186");
  });

  it("stays honest for a brand-new creator with no verified facts", () => {
    const kit = buildSponsorKit(buildCreatorGrowthOverview(input({ accounts: [], categories: [], reviews: [] })), "en");
    expect(kit.shareReady).toBe(false);
    expect(kit.concerns).toHaveLength(4);
    expect(kit.intro).toBe("I am building my creator profile and will only add verified results here.");
    expect(kit.evidence.every(item => item.state === "missing")).toBe(true);
    expect(kit.intro).not.toMatch(/approved|median|verified Instagram/i);
  });
});