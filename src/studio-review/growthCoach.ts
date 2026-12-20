import { buildCreatorGrowthOverview, type CreatorGrowthOverview } from "@/lib/studio/growthCoach";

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
  });
}
