import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef } from "react";
import { apiFetch, ApiError, getWorkspaceSlug } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { acknowledgeRedemptionIntent, getRedemptionIntent, type RedemptionIntent } from "@/lib/redemptionIntent";
import type { NotificationRow } from "@/lib/notifications";
import type { SocialAccountPresentation } from "@/lib/socialAccountPresentation";
import { useI18n } from "@/lib/i18n";

export type SubmissionStatus = "applied" | "joined" | "submitted" | "under_review" | "approved" | "rejected" | "declined" | "expired";
export type Mission = {
  id: string; slug: string; title: string; description?: string;
  category?: string | null; mission_type: string; access_type?: string; points_reward: number;
  cash_reward?: number | null; required_level?: string | null;
  deliverables?: string[] | null; requirements?: string[]; platforms?: string[] | null;
  effort?: "low" | "medium" | "high" | null; brand?: string | null;
  target_audience?: string | null;
  dos?: string[]; donts?: string[]; key_messages?: string[]; reference_links?: string[];
  deadline?: string | null; quota: number; filled: number; status: string;
  my_status?: SubmissionStatus | null;
  creator_workflow_mode?: "legacy" | "active_workspace";
};
export type Gift = {
  id: string; name: string; category?: string; points_cost: number;
  stock_remaining: number; gift_type: string; image_url?: string; status: string;
};
export type Balance = { balance: number; available_to: string | null };
export type Txn = { id: string; type: string; delta: number; balance_after: number; description?: string; source_ref?: string | null; created_at: string };

/** A points entry's label. Entries the system writes itself carry a Chinese description, so
 *  those are labelled from their source in the reader's language; others keep their text. */
export function pointEntryLabel(tx: Txn, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (tx.source_ref === "welcome") return t("app.wallet.entry.welcome", { n: tx.delta });
  if (tx.source_ref?.startsWith("campaign_bonus:")) return t("app.wallet.entry.campaignBonus");
  return tx.description ?? tx.type;
}
export type SocialHandle = { platform: string; handle: string; followers?: number | null; verified?: boolean };
export type Me = {
  id: string;
  display_name?: string;
  avatar_url?: string | null;
  level: string;
  level_seen?: string;
  xp: number;
  phone?: string | null;
  categories?: string[];
  social_handles?: SocialHandle[];
  social_accounts?: SocialAccountPresentation[];
  onboarding_step: number;
  onboarding_completed: boolean;
  referral_code?: string;
  is_trusted?: boolean;
  effective_level?: string;
};
export type SocialPlatform = "instagram" | "threads";
export type SocialSyncStatus = "pending" | "synced" | "stale" | "failed" | "rate_limited";
export type SocialAccount = {
  id: string;
  platform: SocialPlatform;
  handle: string;
  profile_url?: string | null;
  owner_verified: boolean;
  api_synced_at?: string | null;
  sync_status: SocialSyncStatus;
  follower_count?: number | null;
  following_count?: number | null;
  post_count?: number | null;
  bio?: string | null;
  external_avatar_url?: string | null;
  engagement_rate?: number | null;
  avg_likes?: number | null;
  avg_comments?: number | null;
  posting_frequency?: number | null;
  freshness_score?: number | null;
  content_themes?: string[];
  last_error_code?: string | null;
  last_error_message?: string | null;
};
export type SocialTrust = {
  presentations?: SocialAccountPresentation[];
  accounts: Array<{
    id: string;
    platform: SocialPlatform;
    handle: string;
    followerCount: number | null;
    engagementRate: number | null;
    avgLikes: number | null;
    avgComments: number | null;
    freshnessScore: number | null;
    apiSyncedAt: string | null;
    ownerVerified: boolean;
    labels: string[];
  }>;
  badges: string[];
};
export type Passport = {
  level: string;
  xp: number;
  scores: { influence: number | null; reliability: number | null; content: number | null; brandSafety: number | null };
  badges: string[];
  socialTrust?: SocialTrust;
};
export type PassportShare = { token: string; publicUrl: string };
export type PublicProfileHighlight = {
  url: string;
  title: string;
  platform_type: string;
  caption: string | null;
  sort_order: number;
};
export type PortfolioPlatformType = "instagram" | "threads" | "tiktok" | "youtube" | "website" | "case_study" | "other";
export type ProfileMediaLink = {
  id: string;
  creatorId: string;
  workspaceId: string;
  url: string;
  title: string;
  platformType: PortfolioPlatformType;
  caption: string | null;
  sortOrder: number;
  publicHighlight: boolean;
  createdAt: string;
  updatedAt: string;
};
export type ProfileCompleteness = {
  score: number;
  items: Array<{ key: string; label: string; complete: boolean }>;
};
export type CreatorProfileMedia = {
  avatarUrl: string | null;
  portfolioLinks: ProfileMediaLink[];
  publicHighlights: PublicProfileHighlight[];
  published: { avatarUrl: string | null; highlights: PublicProfileHighlight[]; publishedAt: string | null };
  completeness: ProfileCompleteness;
};
export type AvatarUploadMetadata = {
  bucket: "creator-avatars";
  path: string;
  publicUrl: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  maxSizeBytes: number;
};
export type PublicPassport = {
  creator: { displayName: string; avatarUrl: string | null; level: string; xp: number };
  scores: Passport["scores"];
  badges: string[];
  socialTrustBadges: string[];
  profileMedia: {
    highlights: PublicProfileHighlight[];
    publishedAt: string | null;
  };
};
export type OnboardingStatus = { onboarding_step: number; onboarding_completed: boolean; completion_pct: number };
export type RecommendedMission = Pick<Mission, "id" | "slug" | "title" | "points_reward"> & Partial<Mission>;
export type CompleteResult = { referral_code: string; onboarding_completed: boolean; onboarding_step: number };

export function useMissions(category?: string, request = apiFetch) {
  const qs = category && category !== "全部" ? `?category=${encodeURIComponent(category)}` : "";
  return useQuery({
    queryKey: ["missions", category ?? "全部"],
    queryFn: async () => (await request<{ missions: Mission[] }>(`/missions${qs}`)).missions,
  });
}
export function useMission(slug: string) {
  return useQuery({ queryKey: ["mission", slug], queryFn: () => apiFetch<Mission>(`/missions/${slug}`) });
}
export type MissionMatch = Partial<Mission> & {
  id: string; slug: string; title: string;
  category?: string | null; mission_type: string;
  required_level: string;
  points_reward: number; cash_reward?: number | null;
  deadline?: string | null; quota: number; filled: number;
  fit_score: number; reasons: string[]; rationale: string; locked: boolean;
};
export function useMissionMatch() {
  const { lang } = useI18n();
  const list = useQuery({
    queryKey: ["mission-match", lang],
    queryFn: async () => (await apiFetch<{ matches: MissionMatch[] }>(`/match?lang=${lang}`)).matches,
    staleTime: 60_000, // recommendations are stable within a session
  });
  // The AI wording (Chinese only) is swapped in if it arrives; the list never waits for it. Only
  // wording made from the reason on the card is used, as the mission may change between requests.
  const { data: rationales } = useQuery({
    queryKey: ["mission-match-rationales", list.data?.map((m) => [m.id, m.rationale])],
    queryFn: async () => (await apiFetch<{ rationales: Record<string, { source: string; text: string }> }>("/match/rationales")).rationales,
    enabled: lang === "zh" && Boolean(list.data?.length),
    staleTime: Infinity, // avoid re-hitting the LLM for the same reasons
    retry: false,
  });
  const data = useMemo(
    () => list.data?.map((m) => {
      const reworded = rationales?.[m.id];
      return reworded?.source === m.rationale ? { ...m, rationale: reworded.text } : m;
    }),
    [list.data, rationales],
  );
  return { ...list, data };
}
export type Hook = { angle: string; text: string };
export type HookResult = { hooks: Hook[]; source: "ai" | "template" };
export function useGenerateHooks() {
  return useMutation({
    mutationFn: (body: { mission_slug: string; platform: string }) =>
      apiFetch<HookResult>("/copilot/hook-generator", { method: "POST", body: JSON.stringify(body) }),
  });
}
export function useGifts(category?: string, request = apiFetch) {
  const qs = category && category !== "全部" ? `?category=${encodeURIComponent(category)}` : "";
  return useQuery({
    queryKey: ["gifts", category ?? "全部"],
    queryFn: async () => (await request<{ gifts: Gift[] }>(`/redemption/gifts${qs}`)).gifts,
  });
}
export function useBalance(request = apiFetch) {
  return useQuery({ queryKey: ["balance"], queryFn: () => request<Balance>("/wallet/points") });
}
export function usePointHistory() {
  return useQuery({
    queryKey: ["history"],
    queryFn: async () => (await apiFetch<{ transactions: Txn[] }>("/wallet/points/history")).transactions,
  });
}
export function useMe(request = apiFetch) {
  return useQuery({ queryKey: ["me"], queryFn: () => request<Me>("/me") });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { display_name?: string; categories?: string[]; social_handles?: SocialHandle[] }) =>
      apiFetch<Me>("/me/profile", { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["passport"] }); },
  });
}

export function useMarkLevelSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<Me>("/me/level-seen", { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useMyPassport() {
  return useQuery({ queryKey: ["passport"], queryFn: () => apiFetch<Passport>("/me/passport") });
}

export function useSocialAccounts() {
  return useQuery({
    queryKey: ["social-accounts"],
    queryFn: async () => (await apiFetch<{ accounts: SocialAccount[] }>("/social/accounts")).accounts,
  });
}

export function useAddSocialAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { platform: SocialPlatform; handle: string }) =>
      apiFetch<SocialAccount>("/social/accounts", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["social-accounts"] }); qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["passport"] }); },
  });
}

export function useScanSocialAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ account: SocialAccount; labels: string[] }>(`/social/accounts/${id}/scan`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["social-accounts"] });
      qc.invalidateQueries({ queryKey: ["passport"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useIssueVerification() {
  return useMutation({
    mutationFn: (accountId: string) =>
      apiFetch<{ code: string; expiresAt: string }>(`/social/accounts/${accountId}/verification`, { method: "POST" }),
  });
}

export function useConfirmVerification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (accountId: string) =>
      apiFetch<{ account: SocialAccount }>(`/social/accounts/${accountId}/verification/confirm`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["social-accounts"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["passport"] });
    },
  });
}

export function useUseSocialAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (accountId: string) =>
      apiFetch<Me>("/me/avatar/from-social", { method: "POST", body: JSON.stringify({ accountId }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["passport"] });
    },
  });
}

export function useCreatePassportShare() {
  return useMutation({
    mutationFn: () => apiFetch<PassportShare>("/me/passport/share", { method: "POST" }),
  });
}

export function useRevokePassportShare() {
  return useMutation({
    mutationFn: () => apiFetch<{ revoked: boolean }>("/me/passport/share", { method: "DELETE" }),
  });
}

export function usePublicPassport(token: string) {
  return useQuery({
    queryKey: ["public-passport", token],
    queryFn: () => apiFetch<PublicPassport>(`/public/passports/${token}`),
    enabled: Boolean(token),
  });
}

export function useProfileMedia() {
  return useQuery({ queryKey: ["profile-media"], queryFn: () => apiFetch<CreatorProfileMedia>("/me/profile-media") });
}

export function useCreateAvatarUpload() {
  return useMutation({
    mutationFn: (body: { fileName: string; contentType: string; sizeBytes: number }) =>
      apiFetch<AvatarUploadMetadata>("/me/profile-media/avatar-upload", { method: "POST", body: JSON.stringify(body) }),
  });
}

export function useSelectUploadedAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (storagePath: string) =>
      apiFetch<{ avatarUrl: string }>("/me/profile-media/avatar-select", {
        method: "POST",
        body: JSON.stringify({ storagePath }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["profile-media"] });
      qc.invalidateQueries({ queryKey: ["passport"] });
    },
  });
}

export function useCreatePortfolioLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      url: string;
      title: string;
      platform_type: PortfolioPlatformType;
      caption?: string;
      sort_order?: number;
      public_highlight?: boolean;
    }) => apiFetch<{ link: ProfileMediaLink }>("/me/profile-media/portfolio", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile-media"] }),
  });
}

export function useUpdatePortfolioLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiFetch<{ link: ProfileMediaLink }>(`/me/profile-media/portfolio/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile-media"] }),
  });
}

export function useDeletePortfolioLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ deleted: boolean }>(`/me/profile-media/portfolio/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile-media"] }),
  });
}

export function usePublishProfileMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ published: CreatorProfileMedia["published"] }>("/me/profile-media/publish", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profile-media"] });
      qc.invalidateQueries({ queryKey: ["public-passport"] });
    },
  });
}

export type Workspace = { slug: string; name: string; theme: Record<string, string> };
export function useWorkspace() {
  return useQuery({ queryKey: ["workspace"], queryFn: () => apiFetch<Workspace>("/workspace") });
}

export function useOnboardingStatus() {
  return useQuery({ queryKey: ["onboarding-status"], queryFn: () => apiFetch<OnboardingStatus>("/onboarding/status") });
}
export function useRecommendedMissions() {
  return useQuery({
    queryKey: ["recommended-missions"],
    queryFn: async () => (await apiFetch<{ missions: RecommendedMission[] }>("/onboarding/recommended-missions")).missions,
  });
}
export function useSaveProfile() {
  return useMutation({
    mutationFn: (body: { display_name?: string; categories?: string[]; step?: number }) =>
      apiFetch<{ onboarding_step: number }>("/onboarding/profile", { method: "PUT", body: JSON.stringify(body) }),
  });
}
export function useConnectSocial() {
  return useMutation({
    mutationFn: (body: { platform: string; handle: string; followers?: number }) =>
      apiFetch<{ social_handles: unknown[] }>("/onboarding/social/connect", { method: "POST", body: JSON.stringify(body) }),
  });
}
export function useCompleteOnboarding() {
  return useMutation({
    mutationFn: () => apiFetch<CompleteResult>("/onboarding/complete", { method: "POST" }),
  });
}

export type MyMission = {
  review_notes?: string | null;
  id: string;
  status: SubmissionStatus;
  content_urls: string[];
  points_awarded: number;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  creator_workflow_mode?: "legacy" | "active_workspace";
  active_workflow_id?: string | null;
  resubmit_count?: number;
  resubmit_remaining?: number;
  resubmit_available?: boolean;
  closed?: boolean;
  missions: { slug: string; title: string; category?: string; points_reward: number; mission_type: string; revision_limit?: number; creator_workflow_mode?: "legacy" | "active_workspace" };
};

export function useMyMissions(status?: SubmissionStatus, request = apiFetch) {
  const qs = status ? `?status=${status}` : "";
  return useQuery({
    queryKey: ["my-missions", status ?? "all"],
    queryFn: async () => (await request<{ submissions: MyMission[] }>(`/missions/my${qs}`)).submissions,
  });
}

export function useJoinMission(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<MyMission>(`/missions/${slug}/join`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mission", slug] });
      qc.invalidateQueries({ queryKey: ["missions"] });
      qc.invalidateQueries({ queryKey: ["my-missions"] });
      qc.invalidateQueries({ queryKey: ["me"] }); // join awards +10 XP on creators.xp
    },
  });
}

export function useSubmitMission(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { content_urls: string[]; submission_data?: Record<string, unknown>; request_id?: string }) =>
      apiFetch<MyMission>(`/missions/${slug}/submit`, { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mission", slug] });
      qc.invalidateQueries({ queryKey: ["missions"] }); // my_status badge flips joined→submitted
      qc.invalidateQueries({ queryKey: ["my-missions"] });
      qc.invalidateQueries({ queryKey: ["me"] }); // submit awards +25 XP on creators.xp
    },
  });
}

export function useApplyMission(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<MyMission>(`/missions/${slug}/apply`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mission", slug] });
      qc.invalidateQueries({ queryKey: ["missions"] }); // my_status badge → 審批中
      qc.invalidateQueries({ queryKey: ["my-missions"] });
    },
  });
}

/** The raw redeem_gift RPC result (the redemptions row, incl. the issued code). */
export type RedeemResult = {
  id: string;
  gift_id: string;
  code: string | null;
  points_spent: number;
  status: string;
  created_at: string;
};
/** A redemption history row (gift name embedded). */
export type RedemptionHistoryItem = {
  id: string;
  code: string | null;
  points_spent: number;
  status: string;
  created_at: string;
  redemption_gifts: { name: string } | null;
};

export function useRedeemGift() {
  const qc = useQueryClient();
  const intent = useRef<RedemptionIntent | null>(null);
  const mutation = useMutation({
    mutationFn: async (giftId: string) => {
      const workspace = getWorkspaceSlug();
      const { data, error } = await supabase.auth.getSession();
      const session = data.session, owner = session?.user?.id;
      if (error || !session || !owner || !session.access_token) throw new ApiError(401, "no_auth", "Sign in to redeem");
      intent.current = getRedemptionIntent(owner, workspace, giftId);
      const result = await apiFetch<RedeemResult>("/redemption/redeem", { method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "X-Workspace-Slug": workspace },
        body: JSON.stringify({ gift_id: giftId, client_request_id: intent.current.requestId }) });
      const current = await supabase.auth.getSession();
      if (current.error || current.data.session?.user?.id !== owner || getWorkspaceSlug() !== workspace) {
        throw new ApiError(409, "redemption_session_changed", "Account or workspace changed; original intent retained");
      }
      return result;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gifts"] });
      qc.invalidateQueries({ queryKey: ["balance"] });
      qc.invalidateQueries({ queryKey: ["redemptions"] });
      qc.invalidateQueries({ queryKey: ["history"] }); // points ledger gains a 'redeem' row
    },
    onError: (error) => {
      // The shop showed stale stock or balance: refresh it so the card reflects what is redeemable.
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === "out_of_stock") qc.invalidateQueries({ queryKey: ["gifts"] });
      if (code === "insufficient_points") qc.invalidateQueries({ queryKey: ["balance"] });
    },
  });
  return { ...mutation, acknowledge: () => {
    if (intent.current) acknowledgeRedemptionIntent(intent.current);
    intent.current = null;
  } };
}

export function useRedemptions() {
  return useQuery({
    queryKey: ["redemptions"],
    queryFn: async () => (await apiFetch<{ redemptions: RedemptionHistoryItem[] }>("/redemption/history")).redemptions,
  });
}

export type Earnings = { available: number; pending: number };
export type EarningsTxn = {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description?: string;
  created_at: string;
};

export function useEarnings() {
  return useQuery({ queryKey: ["earnings"], queryFn: () => apiFetch<Earnings>("/wallet/earnings") });
}
export function useEarningsHistory() {
  return useQuery({
    queryKey: ["earnings-history"],
    queryFn: async () => (await apiFetch<{ transactions: EarningsTxn[] }>("/wallet/earnings/history")).transactions,
  });
}

export type AssistantCitation = { title: string; sourceType: string; sourceRef: string };
export type AssistantProposal = { kind: "brief"; sections: string[]; token?: string };
export type AssistantProgress = { steps: Array<{ step: string; created_at: string }> };
export function fetchAssistantProgress(requestId: string) {
  return apiFetch<AssistantProgress>("/assistant/progress/" + requestId);
}
export type AssistantReply = { conversation_id?: string | null; request_id: string; answer?: string; citations?: AssistantCitation[]; tools_used?: string[]; proposals?: AssistantProposal[]; limitations?: string[]; state?: string; tool_details?: import("@/lib/studio/types").StudioToolDetail[]; code?: string; persistence: "saved" | "failed" | "unknown" };

export function useAssistantChat() {
  return useMutation({
    mutationFn: (body: { message: string; conversation_id?: string; locale?: string; client_request_id?: string }) =>
      apiFetch<AssistantReply>("/assistant/chat", { method: "POST", body: JSON.stringify(body) }),
  });
}

export type NotificationList = { items: NotificationRow[]; unread_count: number };

export function useNotifications(request = apiFetch) {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: () => request<NotificationList>("/notifications"),
  });
}

/** Lightweight unread count for the nav badge — polls on focus + interval. */
export function useUnreadCount(request = apiFetch) {
  return useQuery({
    queryKey: ["notifications-unread-count"],
    queryFn: async () => (await request<{ count: number }>("/notifications/unread-count")).count,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<{ updated: number }>("/notifications/read", { method: "POST", body: JSON.stringify({ ids }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    },
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ ok: boolean }>("/notifications/read-all", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    },
  });
}

// ── Campaigns ──────────────────────────────────────────────────────────────

export type Campaign = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
  goal_target: number;
  completion_bonus_points: number;
  completion_bonus_xp: number;
  prize_tiers: { rank_from: number; rank_to: number; cash: number; points: number; xp: number }[];
};

export type CampaignDetail = {
  campaign: Campaign;
  missions: { mission_id: string; missions: { title: string; slug: string; status: string } }[];
  my_progress: {
    approved: number;
    goal_reached: boolean;
    bonus_granted: boolean;
    prize_rank: number | null;
    rank: number | null;
  };
};

export type LeaderboardEntry = {
  creator_id: string;
  rank: number;
  approved: number;
  avg_quality: number;
  display_name: string;
  avatar_url: string | null;
  level: number;
  movement: number | null;
};

export function useCampaigns() {
  return useQuery({
    queryKey: ["campaigns"],
    queryFn: async () => (await apiFetch<{ campaigns: Campaign[] }>("/campaigns")).campaigns,
  });
}

export function useCampaign(slug: string) {
  return useQuery({
    queryKey: ["campaign", slug],
    queryFn: () => apiFetch<CampaignDetail>(`/campaigns/${slug}`),
  });
}

export function useCampaignLeaderboard(slug: string) {
  return useQuery({
    queryKey: ["campaign-leaderboard", slug],
    queryFn: async () =>
      (await apiFetch<{ leaderboard: LeaderboardEntry[] }>(`/campaigns/${slug}/leaderboard`)).leaderboard,
  });
}

export * from "./activeMission";
