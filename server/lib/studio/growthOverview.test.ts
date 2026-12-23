// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GrowthOverviewUnavailableError, loadCreatorGrowthOverview } from "./growthOverview";

type Call = { table: string; select: string; filters: Array<[string, unknown]>; limit: number | null };
function fakeClient(rows: Record<string, unknown[]>, fail?: string) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, select: "", filters: [], limit: null };
    calls.push(call);
    const query = {
      select(value: string) { call.select = value; return query; },
      eq(key: string, value: unknown) { call.filters.push([key, value]); return query; },
      in(key: string, value: unknown) { call.filters.push([key, value]); return query; },
      order() { return query; },
      limit(value: number) { call.limit = value; return query; },
      then(resolve: (value: { data: unknown; error: { message: string } | null }) => unknown) {
        return Promise.resolve({ data: rows[table] ?? [], error: fail === table ? { message: "unavailable" } : null }).then(resolve);
      },
    };
    return query;
  };
  return { client: { from } as unknown as Parameters<typeof loadCreatorGrowthOverview>[0], calls };
}

const accounts = [{
  id: "account-a", platform: "instagram", handle: "islandcoffee.hk", owner_verified: true, sync_status: "synced",
  api_synced_at: "2026-12-19T09:00:00.000Z", follower_count: 1840, engagement_rate: 4.8,
  avg_likes: 78.75, avg_comments: 15, posting_frequency: 2.5, content_themes: ["咖啡"],
}];
const snapshots = [{
  account_id: "account-a", scanned_at: "2026-12-19T09:00:00.000Z", status: "synced",
  recent_posts_summary: [
    { id: "post-1", postedAt: "2026-12-18T02:00:00.000Z", likeCount: 145, commentCount: 41 },
    { id: "post-2", postedAt: "2026-12-16T02:00:00.000Z", likeCount: 96, commentCount: 18 },
    { id: "post-3", postedAt: "2026-12-14T02:00:00.000Z", likeCount: 42, commentCount: 6 },
  ],
}, {
  account_id: "account-a", scanned_at: "2026-12-18T09:00:00.000Z", status: "synced",
  recent_posts_summary: [{ id: "older", postedAt: "2026-12-17T02:00:00.000Z", likeCount: 1, commentCount: 0 }],
}];
const reviewRounds = [
  {
    mission_work_item_id: "item-active", round_number: 2, state: "revision_requested", created_at: "2026-12-19T04:00:00.000Z",
    decision_at: "2026-12-19T04:00:00.000Z", creator_response_deadline: "2026-12-22T10:00:00.000Z", reviewer_id: "reviewer-private",
    mission_work_items: { title: "Reel · Instagram" },
    mission_review_items: [
      { category: "quality", required_change_text: "Show the full product before the final call to action.", required: true, position: 1 },
      { category: "compliance", required_change_text: "Identify the paid partnership clearly.", required: true, position: 0 },
    ],
  },
  {
    mission_work_item_id: "item-cleared", round_number: 2, state: "approved_to_publish", created_at: "2026-12-18T04:00:00.000Z",
    decision_at: "2026-12-18T04:00:00.000Z", creator_response_deadline: null, mission_work_items: { title: "Resolved item" }, mission_review_items: [],
  },
  {
    mission_work_item_id: "item-active", round_number: 1, state: "approved_to_publish", created_at: "2026-12-10T04:00:00.000Z",
    decision_at: "2026-12-10T04:00:00.000Z", creator_response_deadline: null, mission_work_items: { title: "Reel · Instagram" }, mission_review_items: [],
  },
  {
    mission_work_item_id: "item-cleared", round_number: 1, state: "revision_requested", created_at: "2026-12-12T04:00:00.000Z",
    decision_at: "2026-12-12T04:00:00.000Z", creator_response_deadline: "2026-12-15T10:00:00.000Z", mission_work_items: { title: "Resolved item" },
    mission_review_items: [{ category: "format", required_change_text: "OLD_CLEARED_CHANGE", required: true, position: 0 }],
  },
];
const reviews = [
  { status: "approved", quality_rating: 5, reviewer_notes: "Clear opening.", reviewed_at: "2026-12-16T04:00:00.000Z", points_awarded: 350, missions: { title: "Weekend café reel" } },
  { status: "submitted", quality_rating: null, reviewer_notes: "Not reviewed", reviewed_at: null, points_awarded: null, missions: { title: "Pending task" } },
];

describe("owner-scoped growth overview", () => {
  it("returns only grouped medians for the actual successful scan and never promotes an older scan to fresh", async () => {
    const snapshot = {
      ...snapshots[0],
      recent_posts_summary: [...snapshots[0].recent_posts_summary, ...[12, 10, 8].map(day => ({
        id: `private-post-${day}`, postedAt: `2026-12-${String(day).padStart(2, "0")}T02:00:00Z`,
        likeCount: day, commentCount: 1, caption: "private caption",
      }))],
    };
    async function read(scanned_at: string) {
      const { client } = fakeClient({ creator_social_accounts: accounts,
        creator_social_scan_snapshots: [{ ...snapshot, scanned_at }] });
      return loadCreatorGrowthOverview(client, { creatorId: "creator-a", now: "2026-12-20T09:00:00Z" });
    }
    const fresh = await read(snapshot.scanned_at);
    expect(fresh.performance.featured?.comparison).toMatchObject({
      latest: { interactions: 114 }, previous: { interactions: 11 },
    });
    expect(JSON.stringify(fresh)).not.toMatch(/private-post|private caption|recent_posts_summary|likeCount/);
    const stale = await read("2026-12-15T09:00:00Z");
    expect(stale.performance.featured?.syncedAt).toBe("2026-12-15T09:00:00Z");
    expect(stale.performance.featured?.comparison).toBeUndefined();
  });

  it("uses only the latest successful snapshot, selected public fields and reviewed feedback", async () => {
    const { client, calls } = fakeClient({ creators: [{ level: "L1", categories: ["咖啡"] }], creator_social_accounts: accounts,
      creator_social_scan_snapshots: snapshots, mission_submissions: reviews, mission_review_rounds: reviewRounds });
    const overview = await loadCreatorGrowthOverview(client, { creatorId: "creator-a", workspaceId: "workspace-a", now: "2026-12-20T09:00:00.000Z" });
    expect(overview).toMatchObject({
      sample: false, generatedAt: "2026-12-20T09:00:00.000Z",
      performance: { state: "pattern", featured: { handle: "islandcoffee.hk", sampleSize: 3, topPost: { likes: 145, comments: 41, interactions: 186 }, medianInteractions: 114 } },
      feedback: { state: "revision", totalReviewed: 1, approved: 1, averageRating: 5, latest: { missionTitle: "Weekend café reel", note: "Clear opening." }, revisions: [{ workItemTitle: "Reel · Instagram", roundNumber: 2, responseDeadline: "2026-12-22T10:00:00.000Z", changes: [{ category: "compliance", text: "Identify the paid partnership clearly.", required: true, position: 0 }, { category: "quality", text: "Show the full product before the final call to action.", required: true, position: 1 }] }] },
      sponsor: { categories: ["咖啡"], completed: 4, total: 4, focus: null },
      signals: { state: "unavailable" },
    });
    const accountCall = calls.find(call => call.table === "creator_social_accounts")!;
    expect(calls.find(call => call.table === "creators")!.filters).toContainEqual(["id", "creator-a"]);
    expect(accountCall.filters).toContainEqual(["workspace_id", "workspace-a"]);
    expect(accountCall.limit).toBe(5);
    expect(accountCall.select).not.toMatch(/bio|avatar|url|error|last_error|following/i);
    expect(calls.find(call => call.table === "creator_social_scan_snapshots")!.filters).toContainEqual(["status", "synced"]);
    expect(calls.find(call => call.table === "mission_submissions")!.filters).toContainEqual(["workspace_id", "workspace-a"]);
    const roundsCall = calls.find(call => call.table === "mission_review_rounds")!;
    expect(roundsCall.filters).toContainEqual(["workspace_id", "workspace-a"]);
    expect(roundsCall.limit).toBe(120);
    // Two foreign keys link these tables, so PostgREST rejects the embed unless one is named.
    expect(roundsCall.select).toContain("mission_review_items!mission_review_items_round_workspace_fk(");
    expect(roundsCall.select).not.toMatch(/reviewer_id|requirement_id|requirements_snapshot|assets|content_urls/i);
    expect(JSON.stringify(overview)).not.toContain("post-1");
    expect(JSON.stringify(overview)).not.toContain("Not reviewed");
    expect(JSON.stringify(overview)).not.toContain("Adfocate offline sample");
    expect(JSON.stringify(overview)).not.toContain("OLD_CLEARED_CHANGE");
    expect(JSON.stringify(overview)).not.toContain("reviewer-private");
    expect(JSON.stringify(overview)).not.toContain("item-active");
  });

  it("reports empty creator data without substituting sample metrics", async () => {
    const { client } = fakeClient({ creators: [{ level: "L1", categories: [] }], creator_social_accounts: [], mission_submissions: [] });
    const overview = await loadCreatorGrowthOverview(client, { creatorId: "creator-a", now: "2026-12-20T09:00:00.000Z" });
    expect(overview.sample).toBe(false);
    expect(overview.performance).toEqual({ state: "unavailable", accountsConnected: 0, featured: null });
    expect(overview.feedback).toMatchObject({ state: "empty", totalReviewed: 0, latest: null, revisions: [] });
    expect(overview.sponsor.completed).toBe(0);
  });

  it.each(["creator_social_accounts", "creator_social_scan_snapshots", "mission_submissions", "mission_review_rounds"])("fails closed when %s cannot be read", async table => {
    const { client } = fakeClient({ creators: [{ level: "L1", categories: [] }], creator_social_accounts: accounts,
      creator_social_scan_snapshots: snapshots, mission_submissions: reviews, mission_review_rounds: reviewRounds }, table);
    await expect(loadCreatorGrowthOverview(client, { creatorId: "creator-a", workspaceId: "workspace-a" })).rejects.toBeInstanceOf(GrowthOverviewUnavailableError);
  });
});
