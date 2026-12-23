import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildCreatorGrowthOverview,
  type CreatorGrowthOverview,
  type GrowthCoachAccount,
  type GrowthCoachPost,
  type GrowthCoachReview,
  type GrowthCoachRevisionRequest,
  type GrowthCoachSyncStatus,
} from "../../../src/lib/studio/growthCoach.js";

export class GrowthOverviewUnavailableError extends Error {
  constructor() { super("growth_overview_unavailable"); this.name = "GrowthOverviewUnavailableError"; }
}

type ReadClient = Pick<SupabaseClient, "from">;
type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((row): row is Row => Boolean(row) && typeof row === "object") : [];
}
function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function stringOrNull(value: unknown): string | null { return typeof value === "string" ? value : null; }
function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
function recentPosts(value: unknown): GrowthCoachPost[] {
  return rows(value).slice(0, 24).map(post => ({
    postedAt: stringOrNull(post.postedAt),
    likeCount: numberOrNull(post.likeCount),
    commentCount: numberOrNull(post.commentCount),
  }));
}
function latestActiveRevisions(value: unknown): GrowthCoachRevisionRequest[] {
  const latestByItem = new Map<string, Row>();
  for (const round of rows(value)) {
    if (typeof round.mission_work_item_id !== "string" || latestByItem.has(round.mission_work_item_id)) continue;
    latestByItem.set(round.mission_work_item_id, round);
  }
  return [...latestByItem.values()].flatMap(round => {
    if (round.state !== "revision_requested") return [];
    const changes = rows(round.mission_review_items).map((item, index) => ({
      category: String(item.category ?? "other") as GrowthCoachRevisionRequest["changes"][number]["category"],
      text: stringOrNull(item.required_change_text) ?? "", required: item.required !== false,
      position: numberOrNull(item.position) ?? index,
    })).filter(change => change.text.trim().length > 0);
    if (!changes.length) return [];
    return [{
      workItemTitle: missionTitle(round.mission_work_items), roundNumber: numberOrNull(round.round_number) ?? 1,
      decisionAt: stringOrNull(round.decision_at), responseDeadline: stringOrNull(round.creator_response_deadline), changes,
    }];
  });
}
function missionTitle(value: unknown): string {
  const mission = Array.isArray(value) ? value[0] : value;
  return mission && typeof mission === "object" ? stringOrNull((mission as Row).title) ?? "" : "";
}

/**
 * Reads only the signed-in creator's own rows through the supplied user-scoped client.
 * No provider is called and no write is made. Incomplete snapshots stay incomplete.
 */
export async function loadCreatorGrowthOverview(
  client: ReadClient,
  scope: Readonly<{ creatorId: string; workspaceId?: string | null; now?: string }>,
): Promise<CreatorGrowthOverview> {
  const workspace = scope.workspaceId;
  const creator = client.from("creators").select("level,categories").eq("id", scope.creatorId).limit(1);
  const accounts = workspace
    ? client.from("creator_social_accounts").select("id,platform,handle,owner_verified,sync_status,api_synced_at,follower_count,engagement_rate,avg_likes,avg_comments,posting_frequency,content_themes")
        .eq("workspace_id", workspace).order("api_synced_at", { ascending: false, nullsFirst: false }).limit(5)
    : client.from("creator_social_accounts").select("id,platform,handle,owner_verified,sync_status,api_synced_at,follower_count,engagement_rate,avg_likes,avg_comments,posting_frequency,content_themes")
        .order("api_synced_at", { ascending: false, nullsFirst: false }).limit(5);
  const reviews = workspace
    ? client.from("mission_submissions").select("status,quality_rating,reviewer_notes,reviewed_at,points_awarded,missions(title)")
        .eq("workspace_id", workspace).order("reviewed_at", { ascending: false, nullsFirst: false }).limit(20)
    : client.from("mission_submissions").select("status,quality_rating,reviewer_notes,reviewed_at,points_awarded,missions(title)")
        .order("reviewed_at", { ascending: false, nullsFirst: false }).limit(20);
  const revisionRounds = workspace
    ? client.from("mission_review_rounds").select("mission_work_item_id,round_number,state,decision_at,creator_response_deadline,created_at,mission_work_items(title),mission_review_items!mission_review_items_round_workspace_fk(category,required_change_text,required,position)")
        .eq("workspace_id", workspace).order("created_at", { ascending: false }).limit(120)
    : client.from("mission_review_rounds").select("mission_work_item_id,round_number,state,decision_at,creator_response_deadline,created_at,mission_work_items(title),mission_review_items!mission_review_items_round_workspace_fk(category,required_change_text,required,position)")
        .order("created_at", { ascending: false }).limit(120);
  const [creatorResult, accountResult, reviewResult, revisionResult] = await Promise.all([creator, accounts, reviews, revisionRounds]);
  if (creatorResult.error || accountResult.error || reviewResult.error || revisionResult.error) throw new GrowthOverviewUnavailableError();

  const accountRows = rows(accountResult.data);
  const ids = accountRows.flatMap(row => typeof row.id === "string" ? [row.id] : []);
  let snapshotRows: Row[] = [];
  if (ids.length) {
    const snapshotResult = await client.from("creator_social_scan_snapshots")
      .select("account_id,scanned_at,recent_posts_summary").in("account_id", ids).eq("status", "synced")
      .order("scanned_at", { ascending: false }).limit(60);
    if (snapshotResult.error) throw new GrowthOverviewUnavailableError();
    snapshotRows = rows(snapshotResult.data);
  }
  const latestPosts = new Map<string, { scannedAt: string | null; posts: GrowthCoachPost[] }>();
  for (const snapshot of snapshotRows) {
    if (typeof snapshot.account_id !== "string" || latestPosts.has(snapshot.account_id)) continue;
    latestPosts.set(snapshot.account_id, {
      scannedAt: stringOrNull(snapshot.scanned_at), posts: recentPosts(snapshot.recent_posts_summary),
    });
  }
  const normalizedAccounts: GrowthCoachAccount[] = accountRows.flatMap(row => {
    if ((row.platform !== "instagram" && row.platform !== "threads") || typeof row.handle !== "string" ||
      typeof row.sync_status !== "string" || typeof row.owner_verified !== "boolean") return [];
    const snapshot = typeof row.id === "string" ? latestPosts.get(row.id) : undefined;
    return [{
      platform: row.platform, handle: row.handle, ownerVerified: row.owner_verified,
      // A newer account update can succeed even if the corresponding scan was never stored.
      syncStatus: row.sync_status as GrowthCoachSyncStatus, apiSyncedAt: snapshot?.scannedAt ?? null,
      followerCount: numberOrNull(row.follower_count), engagementRate: numberOrNull(row.engagement_rate),
      avgLikes: numberOrNull(row.avg_likes), avgComments: numberOrNull(row.avg_comments),
      postingFrequency: numberOrNull(row.posting_frequency), contentThemes: stringList(row.content_themes),
      recentPosts: snapshot?.posts ?? [],
    }];
  });
  const normalizedReviews: GrowthCoachReview[] = rows(reviewResult.data).map(row => ({
    missionTitle: missionTitle(row.missions), status: String(row.status ?? ""),
    qualityRating: numberOrNull(row.quality_rating), reviewerNotes: stringOrNull(row.reviewer_notes),
    reviewedAt: stringOrNull(row.reviewed_at), pointsAwarded: numberOrNull(row.points_awarded),
  }));
  const profile = rows(creatorResult.data)[0] ?? {};
  return buildCreatorGrowthOverview({
    sample: false, generatedAt: scope.now ?? new Date().toISOString(),
    level: stringOrNull(profile.level) ?? "", categories: stringList(profile.categories),
    accounts: normalizedAccounts, reviews: normalizedReviews, revisions: latestActiveRevisions(revisionResult.data),
  });
}
