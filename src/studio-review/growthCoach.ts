import { buildCreatorGrowthOverview, type CreatorGrowthOverview } from "@/lib/studio/growthCoach";

/** Offline provider-shaped output. Values are illustrative and never presented as market data. */
const SAMPLE_GROWTH_SIGNALS = [
  {
    kind: "topic", label: "週末咖啡店探店", locale: "zh-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "咖啡 香港", url: null },
    measure: { name: "mention_count", value: 128, unit: "mentions" }, direction: "rising", sampleSize: 420,
    topics: ["coffee", "local-lifestyle"], limitation: "離線示例：由虛構內容歸類，並非即時或具代表性的香港數據。",
  },
  {
    kind: "topic", label: "Weekend café hopping", locale: "en-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "coffee Hong Kong", url: null },
    measure: { name: "mention_count", value: 128, unit: "mentions" }, direction: "rising", sampleSize: 420,
    topics: ["coffee", "local-lifestyle"], limitation: "Offline sample grouped from illustrative content. It is not live or representative Hong Kong data.",
  },
  {
    kind: "keyword", label: "手沖咖啡", locale: "zh-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "咖啡 香港", url: null },
    measure: { name: "search_volume", value: 880, unit: "queries" }, direction: null, sampleSize: null,
    topics: ["coffee"], limitation: "離線示例：示範搜尋量與提及次數的分別，並非真實查詢數據。",
  },
  {
    kind: "keyword", label: "pour-over coffee", locale: "en-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "coffee Hong Kong", url: null },
    measure: { name: "search_volume", value: 880, unit: "queries" }, direction: null, sampleSize: null,
    topics: ["coffee"], limitation: "Offline sample showing how search volume differs from mentions. These are not real queries.",
  },
  {
    kind: "question", label: "香港有邊間安靜嘅手沖咖啡店？", locale: "zh-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "咖啡 香港", url: null },
    measure: { name: "mention_count", value: 32, unit: "mentions" }, direction: null, sampleSize: 18,
    topics: ["coffee", "local-lifestyle"], limitation: "離線示例：只示範如何呈現受眾提問，並非實際收集到的留言。",
  },
  {
    kind: "question", label: "Which quiet pour-over café should I try in Hong Kong?", locale: "en-HK", region: "HK",
    windowStart: "2026-12-14T00:00:00+08:00", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
    source: { provider: "Adfocate offline sample", dataset: "hk-coffee-growth-demo", query: "coffee Hong Kong", url: null },
    measure: { name: "mention_count", value: 32, unit: "mentions" }, direction: null, sampleSize: 18,
    topics: ["coffee", "local-lifestyle"], limitation: "Offline sample showing how an audience question could appear. It was not collected from real comments.",
  },
] as const;
/** Fixed sample used only by the disconnected review client. */
export function createSampleGrowthOverview(): CreatorGrowthOverview {
  return buildCreatorGrowthOverview({
    sample: true, generatedAt: "2026-12-20T09:10:00.000Z", level: "L1",
    categories: ["咖啡", "生活"],
    accounts: [{
      platform: "instagram", handle: "islandcoffee.hk", ownerVerified: false, syncStatus: "synced",
      apiSyncedAt: "2026-12-19T09:00:00.000Z", followerCount: 1840, engagementRate: 4.8,
      avgLikes: 78.75, avgComments: 15, postingFrequency: 2.5, contentThemes: ["咖啡", "手沖"],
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
    }],
    reviews: [
      {
        missionTitle: "Weekend café reel", status: "approved", qualityRating: 4,
        reviewerNotes: "Good pace. Add on-screen captions so people can follow without sound.",
        reviewedAt: "2026-12-18T04:00:00.000Z", pointsAwarded: 350,
      },
      {
        missionTitle: "Cozy café carousel", status: "approved", qualityRating: 5,
        reviewerNotes: "The step-by-step flow was clear and used your own photos.",
        reviewedAt: "2026-12-08T04:00:00.000Z", pointsAwarded: 300,
      },
      {
        missionTitle: "New drink opening", status: "rejected", qualityRating: null,
        reviewerNotes: "Identify the paid partnership clearly and show the full product.",
        reviewedAt: "2026-11-28T04:00:00.000Z", pointsAwarded: 0,
      },
    ],
    revisions: [{
      workItemTitle: "New drink opening · Reel", roundNumber: 2,
      decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-22T10:00:00.000Z",
      changes: [
        { category: "compliance", text: "Identify the paid partnership clearly.", required: true, position: 0 },
        { category: "quality", text: "Show the full product before the final call to action.", required: true, position: 1 },
      ],
    }],    signals: {
      observations: SAMPLE_GROWTH_SIGNALS,
      audiences: [
        { locale: "zh-HK", region: "HK", interests: ["coffee", "local-lifestyle"] },
        { locale: "en-HK", region: "HK", interests: ["coffee", "local-lifestyle"] },
      ],
    },
  });
}
