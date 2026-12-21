/** Read-only creator guidance derived from stored social snapshots and reviewed missions. */
import { buildCreatorGrowthSignals, type CreatorGrowthSignals, type GrowthSignalAudience, type GrowthSignalMeasure } from "./growthSignals.js";
export type GrowthCoachPlatform = "instagram" | "threads";
export type GrowthCoachSyncStatus = "pending" | "synced" | "stale" | "failed" | "rate_limited";
export type GrowthCoachPost = Readonly<{ postedAt: string | null; likeCount: number | null; commentCount: number | null }>;
export type GrowthCoachAccount = Readonly<{
  platform: GrowthCoachPlatform;
  handle: string;
  ownerVerified: boolean;
  syncStatus: GrowthCoachSyncStatus;
  apiSyncedAt: string | null;
  followerCount: number | null;
  engagementRate: number | null;
  avgLikes: number | null;
  avgComments: number | null;
  postingFrequency: number | null;
  contentThemes: readonly string[];
  recentPosts: readonly GrowthCoachPost[];
}>;
export type GrowthCoachReview = Readonly<{
  missionTitle: string;
  status: string;
  qualityRating: number | null;
  reviewerNotes: string | null;
  reviewedAt: string | null;
  pointsAwarded: number | null;
}>;
export type GrowthCoachRevisionCategory = "format" | "key_message" | "compliance" | "quality" | "other";
export type GrowthCoachRevisionChange = Readonly<{
  category: GrowthCoachRevisionCategory;
  text: string;
  required: boolean;
  position: number;
}>;
export type GrowthRevisionDeadlineState = "overdue" | "due_today" | "due_tomorrow" | "upcoming" | "unknown";
export type GrowthSnapshotFreshness = Readonly<{ state: "fresh" | "stale" | "unknown"; ageHours: number | null }>;
export type GrowthCoachRevisionRequest = Readonly<{
  workItemTitle: string;
  roundNumber: number;
  decisionAt: string | null;
  responseDeadline: string | null;
  changes: readonly GrowthCoachRevisionChange[];
}>;export type GrowthCoachInput = Readonly<{
  sample: boolean;
  generatedAt: string;
  level: string;
  categories: readonly string[];
  accounts: readonly GrowthCoachAccount[];
  reviews: readonly GrowthCoachReview[];
  revisions?: readonly GrowthCoachRevisionRequest[];
  signals?: Readonly<{ observations: unknown; audiences: readonly GrowthSignalAudience[] }>;
}>;

export type GrowthPostGroup = Readonly<{
  start: string;
  end: string;
  likes: number;
  comments: number;
  interactions: number;
}>;
export type GrowthPostComparison = Readonly<{
  statistic: "median_per_post";
  postsPerGroup: 3;
  latest: GrowthPostGroup;
  previous: GrowthPostGroup;
}>;
export type GrowthPerformanceEvidence = Readonly<{
  platform: GrowthCoachPlatform;
  handle: string;
  ownerVerified: boolean;
  syncStatus: GrowthCoachSyncStatus;
  syncedAt: string;
  followerCount: number | null;
  engagementRate: number | null;
  sampleSize: number;
  topPost: Readonly<{ postedAt: string | null; likes: number; comments: number; interactions: number }>;
  medianInteractions: number;
  comparison?: GrowthPostComparison;
}>;
export type GrowthCoachPerformance = Readonly<{
  state: "pattern" | "steady" | "limited" | "unavailable";
  accountsConnected: number;
  featured: GrowthPerformanceEvidence | null;
}>;
export type GrowthCoachFeedback = Readonly<{
  state: "revision" | "available" | "empty";
  totalReviewed: number;
  approved: number;
  rejected: number;
  averageRating: number | null;
  revisions: readonly GrowthCoachRevisionRequest[];
  latest: Readonly<{
    missionTitle: string;
    status: string;
    rating: number | null;
    note: string | null;
    reviewedAt: string;
  }> | null;
}>;
export type GrowthReadinessId = "social" | "profile" | "proof" | "performance";
export type GrowthCoachSponsor = Readonly<{
  categories: readonly string[];
  checks: readonly Readonly<{ id: GrowthReadinessId; done: boolean }>[];
  completed: number;
  total: number;
  focus: GrowthReadinessId | null;
}>;
export type CreatorGrowthOverview = Readonly<{
  sample: boolean;
  generatedAt: string;
  performance: GrowthCoachPerformance;
  feedback: GrowthCoachFeedback;
  sponsor: GrowthCoachSponsor;
  signals: CreatorGrowthSignals;
}>;

const PLATFORMS: readonly GrowthCoachPlatform[] = ["instagram", "threads"];
const SYNC_STATES: readonly GrowthCoachSyncStatus[] = ["pending", "synced", "stale", "failed", "rate_limited"];
const REVISION_CATEGORIES: readonly GrowthCoachRevisionCategory[] = ["format", "key_message", "compliance", "quality", "other"];
const COUNT_LIMIT = 1_000_000_000_000;

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const visible = Array.from(value.normalize("NFC"), char => char.codePointAt(0)! <= 31 || char.codePointAt(0) === 127 ? " " : char).join("");
  return Array.from(visible.replace(/\s+/g, " ").trim())
    .slice(0, max).join("");
}
function amount(value: unknown, integer = false): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= COUNT_LIMIT &&
    (!integer || Number.isInteger(value)) ? value : null;
}
function timestamp(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}
function median(values: readonly number[]): number {
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}
function round(value: number): number { return Math.round(value * 100) / 100; }

function cleanAccount(account: GrowthCoachAccount): GrowthCoachAccount | null {
  if (!PLATFORMS.includes(account.platform) || !SYNC_STATES.includes(account.syncStatus)) return null;
  const handle = clean(account.handle.replace(/^@+/, ""), 64);
  if (!handle) return null;
  return {
    platform: account.platform, handle, ownerVerified: account.ownerVerified === true, syncStatus: account.syncStatus,
    apiSyncedAt: timestamp(account.apiSyncedAt), followerCount: amount(account.followerCount, true),
    engagementRate: amount(account.engagementRate), avgLikes: amount(account.avgLikes), avgComments: amount(account.avgComments),
    postingFrequency: amount(account.postingFrequency),
    contentThemes: account.contentThemes.map(value => clean(value, 60)).filter(Boolean).slice(0, 12),
    recentPosts: account.recentPosts.slice(0, 24).map(post => ({
      postedAt: timestamp(post.postedAt), likeCount: amount(post.likeCount, true), commentCount: amount(post.commentCount, true),
    })),
  };
}

/** Sort before checking counts so an incomplete recent post is never replaced by an older one. */
function comparePostGroups(account: GrowthCoachAccount, syncedAt: string, generatedAt: string): GrowthPostComparison | undefined {
  if (account.recentPosts.length < 6 || snapshotFreshness(account.syncStatus, syncedAt, generatedAt).state !== "fresh") return;
  const cutoff = Math.min(Date.parse(syncedAt), Date.parse(generatedAt));
  const dated = account.recentPosts.map(post => ({ ...post, time: Date.parse(post.postedAt ?? "") }));
  if (dated.some(post => !Number.isFinite(post.time) || post.time > cutoff)) return;
  dated.sort((a, b) => b.time - a.time);
  const six = dated.slice(0, 6);
  if (six.some((post, index) => post.time === dated[index + 1]?.time ||
    post.likeCount === null || post.commentCount === null)) return;
  const group = (posts: typeof six): GrowthPostGroup => ({
    start: signalDate(posts[2].postedAt!), end: signalDate(posts[0].postedAt!),
    likes: median(posts.map(post => post.likeCount!)),
    comments: median(posts.map(post => post.commentCount!)),
    interactions: median(posts.map(post => post.likeCount! + post.commentCount!)),
  });
  return { statistic: "median_per_post", postsPerGroup: 3, latest: group(six.slice(0, 3)), previous: group(six.slice(3)) };
}

function performanceFrom(cleanAccounts: readonly GrowthCoachAccount[], generatedAt: string): GrowthCoachPerformance {
  const eligible = cleanAccounts.flatMap(account => {
    if (!account.apiSyncedAt) return [];
    const posts = account.recentPosts.flatMap(post => post.likeCount === null || post.commentCount === null ? [] :
      [{ postedAt: post.postedAt, likes: post.likeCount, comments: post.commentCount, interactions: post.likeCount + post.commentCount }]);
    return [{ account, posts }];
  }).sort((left, right) => {
    const rank = Number(right.account.syncStatus === "synced") - Number(left.account.syncStatus === "synced");
    return rank || (Date.parse(right.account.apiSyncedAt!) - Date.parse(left.account.apiSyncedAt!));
  });
  const matches = eligible.filter(entry => entry.posts.length > 0);
  const picked = matches[0];
  if (!picked) return { state: "unavailable", accountsConnected: cleanAccounts.length, featured: null };
  const top = picked.posts.reduce((best, post) => post.interactions > best.interactions ? post : best);
  const center = median(picked.posts.map(post => post.interactions));
  const comparison = comparePostGroups(picked.account, picked.account.apiSyncedAt!, generatedAt);
  const state: GrowthCoachPerformance["state"] = picked.posts.length < 3 ? "limited" : top.interactions > center ? "pattern" : "steady";
  return {
    state, accountsConnected: cleanAccounts.length,
    featured: {
      platform: picked.account.platform, handle: picked.account.handle, ownerVerified: picked.account.ownerVerified,
      syncStatus: picked.account.syncStatus, syncedAt: picked.account.apiSyncedAt!, followerCount: picked.account.followerCount,
      engagementRate: picked.account.engagementRate, sampleSize: picked.posts.length,
      topPost: { postedAt: top.postedAt, likes: top.likes, comments: top.comments, interactions: top.interactions },
      medianInteractions: center,
      ...(comparison ? { comparison } : {}),
    },
  };
}

function revisionsFrom(revisions: readonly GrowthCoachRevisionRequest[]): GrowthCoachRevisionRequest[] {
  if (!Array.isArray(revisions)) return [];
  return revisions.slice(0, 6).flatMap(request => {
    if (!request || typeof request !== "object" || !Array.isArray(request.changes)) return [];
    const rawChanges: readonly GrowthCoachRevisionChange[] = request.changes;
    const changes = rawChanges.slice(0, 12).flatMap((change, index) => {
      if (!change || typeof change !== "object") return [];
      const text = clean(change.text, 500);
      if (!text) return [];
      const category = REVISION_CATEGORIES.includes(change.category) ? change.category : "other";
      const position = amount(change.position, true);
      return [{ category, text, required: change.required !== false, position: position === null ? index : position }];
    }).sort((left, right) => left.position - right.position).slice(0, 12);
    if (!changes.length) return [];
    const rawRound = amount(request.roundNumber, true);
    const roundNumber = rawRound !== null && rawRound >= 1 && rawRound <= 1000 ? rawRound : 1;
    return [{
      workItemTitle: clean(request.workItemTitle, 120) || "Submission", roundNumber,
      decisionAt: timestamp(request.decisionAt), responseDeadline: timestamp(request.responseDeadline), changes,
    }];
  });
}
function feedbackFrom(reviews: readonly GrowthCoachReview[], revisions: readonly GrowthCoachRevisionRequest[]): GrowthCoachFeedback {
  const rows = reviews.flatMap(review => {
    const reviewedAt = timestamp(review.reviewedAt);
    if (!reviewedAt) return [];
    const status = clean(review.status, 40).toLowerCase();
    if (!status) return [];
    const rating = amount(review.qualityRating, true);
    return [{
      missionTitle: clean(review.missionTitle, 120) || "—", status, reviewedAt,
      rating: status === "approved" && rating !== null && rating >= 1 && rating <= 5 ? rating : null,
      note: clean(review.reviewerNotes, 500) || null, points: amount(review.pointsAwarded, true),
    }];
  }).sort((left, right) => Date.parse(right.reviewedAt) - Date.parse(left.reviewedAt));
  const ratings = rows.flatMap(row => row.rating === null ? [] : [row.rating]);
  const latest = rows.find(row => row.note !== null || row.rating !== null);
  return {
    state: revisions.length ? "revision" : latest ? "available" : "empty", totalReviewed: rows.length, revisions,
    approved: rows.filter(row => row.status === "approved").length,
    rejected: rows.filter(row => row.status === "rejected").length,
    averageRating: ratings.length ? round(ratings.reduce((total, value) => total + value, 0) / ratings.length) : null,
    latest: latest ? { missionTitle: latest.missionTitle, status: latest.status, rating: latest.rating, note: latest.note, reviewedAt: latest.reviewedAt } : null,
  };
}

function sponsorFrom(accounts: readonly GrowthCoachAccount[], categories: readonly string[],
  feedback: GrowthCoachFeedback, performance: GrowthCoachPerformance): GrowthCoachSponsor {
  const normalizedCategories: string[] = [];
  const seenCategories = new Set<string>();
  for (const value of categories) {
    const category = clean(value, 60);
    const key = category.toLocaleLowerCase("en");
    if (!category || seenCategories.has(key)) continue;
    seenCategories.add(key); normalizedCategories.push(category);
    if (normalizedCategories.length === 12) break;
  }
  const checks = [
    { id: "social" as const, done: accounts.some(account => account.ownerVerified === true) },
    { id: "profile" as const, done: normalizedCategories.length > 0 },
    { id: "proof" as const, done: feedback.approved > 0 },
    { id: "performance" as const, done: performance.featured !== null && performance.featured.sampleSize >= 3 },
  ];
  return { categories: normalizedCategories, checks, completed: checks.filter(check => check.done).length, total: checks.length, focus: checks.find(check => !check.done)?.id ?? null };
}

export function buildCreatorGrowthOverview(input: GrowthCoachInput): CreatorGrowthOverview {
  const accounts = input.accounts.map(cleanAccount).filter((account): account is GrowthCoachAccount => account !== null);
  const generatedAt = timestamp(input.generatedAt) ?? new Date(0).toISOString();
  const performance = performanceFrom(accounts, generatedAt);
  const feedback = feedbackFrom(input.reviews, revisionsFrom(input.revisions ?? []));
  const signals = input.signals
    ? buildCreatorGrowthSignals(input.signals.observations, input.signals.audiences, generatedAt)
    : { state: "unavailable" as const };
  return {
    sample: input.sample === true, generatedAt,
    performance, feedback, sponsor: sponsorFrom(accounts, input.categories, feedback, performance), signals,
  };
}

export type GrowthCoachTopic = "performance" | "feedback" | "sponsor" | "signals";
export type GrowthCoachLocale = "zh-HK" | "en";
export type GrowthCoachCopy = Readonly<Record<GrowthCoachTopic, Readonly<{ label: string; headline: string; prompt: string; answer: string }>>>;

export function detectGrowthCoachTopic(message: string): GrowthCoachTopic | null {
  if (/趨勢|熱門話題|關鍵字|what(?:'s| is) trending|trends?.{0,24}(?:topics?|keywords?)|topics?.{0,16}keywords?/i.test(message)) return "signals";
  if (/品牌贊助|贊助|sponsor(?:ship|s|ed)?\b|品牌合作.{0,12}(?:準備|機會)|ready.{0,20}brand.{0,15}(?:collab|partner)/i.test(message)) return "sponsor";
  if (/(?:品牌|審核|任務).{0,14}(?:評語|評價|回饋|點評)|what feedback have brands|brand feedback|reviewer feedback/i.test(message)) return "feedback";
  if (/最近.{0,12}(?:內容|貼文).{0,8}表現|(?:內容|貼文).{0,6}表現最好|what(?:'s| is) working in my (?:recent )?(?:content|posts)|how (?:is|are) my (?:recent )?(?:content|posts).{0,20}perform/i.test(message)) return "performance";
  return null;
}

const SAMPLE_FEEDBACK: Readonly<Record<string, Readonly<Record<GrowthCoachLocale, string>>>> = {
  "Good pace. Add on-screen captions so people can follow without sound.": {
    "zh-HK": "節奏自然。請加上字幕，讓觀眾靜音觀看時也能跟上內容。",
    en: "Good pace. Add on-screen captions so people can follow without sound.",
  },
  "The step-by-step flow was clear and used your own photos.": {
    "zh-HK": "步驟清楚，亦使用了你自己拍攝的照片。",
    en: "The step-by-step flow was clear and used your own photos.",
  },
  "Identify the paid partnership clearly and show the full product.": {
    "zh-HK": "請清楚標明付費合作關係，並展示完整產品。",
    en: "Identify the paid partnership clearly and show the full product.",
  },
};

const SAMPLE_REVISION_TEXT: Readonly<Record<string, Readonly<Record<GrowthCoachLocale, string>>>> = {
  "Identify the paid partnership clearly.": {
    "zh-HK": "清楚標明付費合作關係。", en: "Identify the paid partnership clearly.",
  },
  "Show the full product before the final call to action.": {
    "zh-HK": "在最後行動邀請前展示完整產品。", en: "Show the full product before the final call to action.",
  },
};
/** Localizes only the fixed preview samples. Real reviewer text is always returned unchanged. */
export function growthRevisionChangeText(value: string, sample: boolean, locale: GrowthCoachLocale): string {
  return sample ? SAMPLE_REVISION_TEXT[value]?.[locale] ?? value : value;
}
function short(value: string, limit: number): string {
  const chars = Array.from(value);
  return chars.length > limit ? chars.slice(0, limit).join("").trimEnd() + "…" : value;
}
function statusLabel(status: string, en: boolean): string {
  if (status === "approved") return en ? "approved" : "已通過";
  if (status === "rejected") return en ? "not approved" : "未通過";
  return en ? status.replace(/_/g, " ") : "已審核";
}
function readinessLabel(id: GrowthReadinessId, en: boolean): string {
  const labels: Record<GrowthReadinessId, [string, string]> = {
    social: ["已驗證社群帳號", "Verified social account"], profile: ["已填寫創作範疇", "Creator categories added"],
    proof: ["有已通過的品牌任務", "An approved brand mission"], performance: ["有足夠近期表現資料", "Enough recent performance data"],
  };
  return labels[id][en ? 1 : 0];
}
function focusAction(id: GrowthReadinessId | null, overview: CreatorGrowthOverview, en: boolean): string {
  const zh: Record<GrowthReadinessId, string> = {
    social: "連接並驗證你的社群帳號，讓品牌知道這個帳號屬於你。",
    profile: "在品牌設定加入你主要創作的內容範疇。",
    proof: "先完成一個適合你的品牌任務並取得通過紀錄。",
    performance: "同步至少 3 篇有公開讚好及留言的貼文，讓品牌看到近期表現。",
  };
  const english: Record<GrowthReadinessId, string> = {
    social: "Connect and verify your social account so brands know it belongs to you.",
    profile: "Add your main creator categories in brand settings.",
    proof: "Complete one suitable brand mission and earn an approved record.",
    performance: "Sync at least three recent posts with visible likes and comments so brands can see how you perform.",
  };
  if (id) return (en ? english : zh)[id];
  return en ? "Review the current open missions and choose ones that fit your categories." : "查看目前開放的品牌任務，挑選符合你創作範疇的機會。";
}

function signalDate(value: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  return `${parts.find(part => part.type === "year")?.value ?? ""}-${parts.find(part => part.type === "month")?.value ?? ""}-${parts.find(part => part.type === "day")?.value ?? ""}`;
}
function plainSignalText(value: string): string {
  return Array.from(value).filter(char => !"\\`*_{}[]<>#|~".includes(char)).join("");
}
function signalKindLabel(kind: "topic" | "keyword" | "question", en: boolean): string {
  const labels: Record<typeof kind, [string, string]> = {
    topic: ["熱門話題", "Topic"], keyword: ["關鍵字", "Keyword"], question: ["受眾提問", "Audience question"],
  };
  return labels[kind][en ? 1 : 0];
}
function revisionCategoryLabel(category: GrowthCoachRevisionCategory, en: boolean): string {
  const labels: Record<GrowthCoachRevisionCategory, [string, string]> = {
    format: ["格式", "Format"], key_message: ["關鍵訊息", "Key message"], compliance: ["合規與披露", "Compliance"],
    quality: ["內容品質", "Quality"], other: ["其他", "Other"],
  };
  return labels[category][en ? 1 : 0];
}
function signalMeasureLabel(measure: GrowthSignalMeasure, en: boolean): string {
  const value = measure.value.toLocaleString(en ? "en-HK" : "zh-HK");
  if (measure.name === "search_volume") return en ? `${value} searches` : `${value} 次搜尋`;
  if (measure.name === "relative_interest") return en ? `${value}/100 relative interest` : `相對興趣 ${value}/100`;
  if (measure.name === "rank") return en ? `rank ${value}` : `排名第 ${value} 位`;
  return en ? `${value} mentions` : `${value} 次提及`;
}

const FRESH_SNAPSHOT_MS = 72 * 60 * 60 * 1000;

/** Freshness is a product rule over the stored successful snapshot time, not a live provider check. */
export function growthPerformanceFreshness(overview: Pick<CreatorGrowthOverview, "generatedAt" | "performance">): GrowthSnapshotFreshness {
  const featured = overview.performance.featured;
  if (!featured) return { state: "unknown", ageHours: null };
  return snapshotFreshness(featured.syncStatus, featured.syncedAt, overview.generatedAt);
}
function snapshotFreshness(status: GrowthCoachSyncStatus, syncedAt: string, generatedAt: string): GrowthSnapshotFreshness {
  const generated = Date.parse(generatedAt), synced = Date.parse(syncedAt);
  if (!Number.isFinite(generated) || !Number.isFinite(synced)) return { state: "stale", ageHours: null };
  const delta = generated - synced;
  const ageHours = Math.max(0, Math.floor(delta / (60 * 60 * 1000)));
  const stale = status !== "synced" || delta > FRESH_SNAPSHOT_MS || delta < -5 * 60 * 1000;
  return { state: stale ? "stale" : "fresh", ageHours };
}
function hongKongDay(value: string): number | null {
  if (!Number.isFinite(Date.parse(value))) return null;
  const day = Date.parse(signalDate(value) + "T00:00:00.000Z");
  return Number.isFinite(day) ? Math.floor(day / (24 * 60 * 60 * 1000)) : null;
}
/** Calendar urgency uses the Hong Kong date, while an already passed timestamp is overdue immediately. */
export function growthRevisionDeadlineState(generatedAt: string, responseDeadline: string | null): GrowthRevisionDeadlineState {
  if (!responseDeadline) return "unknown";
  const generated = Date.parse(generatedAt), deadline = Date.parse(responseDeadline);
  if (!Number.isFinite(generated) || !Number.isFinite(deadline)) return "unknown";
  if (deadline < generated) return "overdue";
  const today = hongKongDay(generatedAt), due = hongKongDay(responseDeadline);
  if (today === null || due === null) return "unknown";
  if (due <= today) return "due_today";
  if (due === today + 1) return "due_tomorrow";
  return "upcoming";
}
function revisionDeadlineLabel(responseDeadline: string | null, generatedAt: string, en: boolean): string {
  if (!responseDeadline) return "";
  const date = signalDate(responseDeadline);
  const state = growthRevisionDeadlineState(generatedAt, responseDeadline);
  if (en) {
    if (state === "overdue") return ` · reply was due ${date} · overdue`;
    if (state === "due_today") return ` · due today · ${date}`;
    if (state === "due_tomorrow") return ` · due tomorrow · ${date}`;
    return ` · reply by ${date}`;
  }
  if (state === "overdue") return ` · 回覆期限 ${date} · 已逾期`;
  if (state === "due_today") return ` · 今日截止 · ${date}`;
  if (state === "due_tomorrow") return ` · 明日截止 · ${date}`;
  return ` · 回覆期限 ${date}`;
}
function snapshotAge(ageHours: number | null, en: boolean): string {
  if (ageHours === null) return en ? "at an unknown age" : "時間不明";
  if (ageHours < 1) return en ? "less than an hour old" : "不足 1 小時前";
  if (ageHours < 72) return en ? `about ${ageHours} ${ageHours === 1 ? "hour" : "hours"} old` : `約 ${ageHours} 小時前`;
  const days = Math.max(1, Math.round(ageHours / 24));
  return en ? `about ${days} days old` : `約 ${days} 日前`;
}
function staleSyncGuidance(syncStatus: string, en: boolean, futureSync = false): string {
  if (futureSync) return en ? "The stored sync time is later than this snapshot. Sync again before comparing new posts." : "儲存嘅同步時間遲過呢個快照，比較新貼文之前請再同步一次。";
  if (en) {
    if (syncStatus === "pending") return "A refresh is still pending. Check again once it finishes.";
    if (syncStatus === "rate_limited") return "The latest refresh was rate limited. Wait for the limit to reset before retrying.";
    if (syncStatus === "failed") return "The latest refresh failed. Retry the sync before comparing new posts.";
    if (syncStatus === "stale") return "The platform data is marked stale. Sync again before comparing new posts.";
    return "This snapshot is over three days old. Sync again before comparing new posts.";
  }
  if (syncStatus === "pending") return "最新一次更新仲喺處理中，完成之後再返嚟睇。";
  if (syncStatus === "rate_limited") return "最新一次同步被限流，請等限流解除之後再試。";
  if (syncStatus === "failed") return "最新一次同步失敗，比較新貼文之前請再試同步。";
  if (syncStatus === "stale") return "平台資料顯示為過時，比較新貼文之前請再同步一次。";
  return "呢個快照已經超過 3 日，想用最新數據比較，請再同步一次。";
}
/** One deterministic wording source for the welcome card and scripted preview replies. */
export function growthCoachCopy(overview: CreatorGrowthOverview, locale: GrowthCoachLocale): GrowthCoachCopy {
  const en = locale === "en";
  const p = overview.performance, a = p.featured;
  const freshness = growthPerformanceFreshness(overview);
  const snapshotDate = a ? signalDate(a.syncedAt) : "";
  const snapshotStatus = a ? a.syncStatus.replace(/_/g, " ") : "";
  const age = snapshotAge(freshness.ageHours, en);
  const futureSync = Boolean(a && Date.parse(a.syncedAt) > Date.parse(overview.generatedAt) + 5 * 60 * 1000);
  const freshnessNote = !a ? "" : freshness.state === "fresh"
    ? (en ? `\n\n**Snapshot freshness**\nFresh. The last successful snapshot is from ${snapshotDate}, ${age}. Check again after your next post or in a few days.` : `\n\n**快照新鮮度**\n新鮮。最後成功同步：${snapshotDate}，${age}。發佈下一篇內容或者過幾日後再同步。`)
    : (en
      ? `\n\n**Snapshot freshness**\nStale. ${a.syncStatus !== "synced" ? `The last refresh state is ${snapshotStatus}. These figures come from the last successful snapshot at ${snapshotDate}, ${age}.` : `The last successful snapshot is from ${snapshotDate}, ${age}.`} ${staleSyncGuidance(a.syncStatus, true, futureSync)}`
      : `\n\n**快照新鮮度**\n已過時。${a.syncStatus !== "synced" ? `最近一次更新狀態係 ${snapshotStatus}。以上數字來自 ${snapshotDate} 最後一次成功同步嘅快照，${age}。` : `最後一次成功同步嘅快照來自 ${snapshotDate}，${age}。`}${staleSyncGuidance(a.syncStatus, false, futureSync)}`);
  let performanceHeadline: string;
  let performanceAnswer: string;
  if (p.state === "pattern" && a) {
    performanceHeadline = en
      ? `Your top recent post had ${a.topPost.interactions} likes and comments combined`
      : `最近最高一篇有 ${a.topPost.interactions} 次讚好及留言`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nThe latest synced sample from @${a.handle} covers ${a.sampleSize} posts. Your highest post had ${a.topPost.likes} likes and ${a.topPost.comments} comments, or ${a.topPost.interactions} public interactions combined.\n\nYour typical post in this sample had ${a.medianInteractions} public interactions. These figures only include visible likes and comments. The snapshot does not include views, shares or saves.${freshnessNote}\n\n**Next step**\nLook back at the comments on your strongest post. Choose one question people actually asked there and test a follow-up that answers it. Change one element next time and compare the same visible interactions.`
      : `**最近內容表現**\n\n@${a.handle} 最近同步的樣本有 ${a.sampleSize} 篇貼文。表現最高的一篇有 ${a.topPost.likes} 個讚好及 ${a.topPost.comments} 個留言，合共 ${a.topPost.interactions} 次公開互動。\n\n同一批樣本的中位數係 ${a.medianInteractions} 次公開互動。呢個數字只計公開讚好及留言，快照未提供觀看次數、分享或珍藏。${freshnessNote}\n\n**下一步**\n回看最高互動嗰篇嘅留言，揀一個觀眾真係問過嘅問題，試下下一篇直接回答。下次只改一個元素，再比較同類貼文嘅公開互動。`;
  } else if (p.state === "steady" && a) {
    performanceHeadline = en
      ? `Your ${a.sampleSize} recent posts are performing similarly`
      : `最近 ${a.sampleSize} 篇貼文的互動表現接近`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nAcross the latest synced sample from @${a.handle}, the highest post had ${a.topPost.interactions} likes and comments combined. The median was ${a.medianInteractions}, so no single post stands clearly apart yet.\n\n**Next step**\nTry one small change in your next post, such as a clearer opening or a direct question. Compare visible likes and comments with this sample of ${a.sampleSize} posts.\n\nThese figures only include public likes and comments. The snapshot does not include views, shares or saves.${freshnessNote}`
      : `**最近內容表現**\n\n@${a.handle} 最近同步的 ${a.sampleSize} 篇樣本中，最高一篇有 ${a.topPost.interactions} 次讚好及留言，中位數係 ${a.medianInteractions} 次，暫時未見單一貼文明顯拋離其他內容。\n\n**下一步**\n下一篇試一個小改動，例如更清楚的開場或直接問觀眾一個問題。再同呢 ${a.sampleSize} 篇樣本比較公開讚好及留言。\n\n呢個數字只計公開讚好及留言，快照未提供觀看次數、分享或珍藏。${freshnessNote}`;
  } else if (p.state === "limited" && a) {
    performanceHeadline = en
      ? `${a.sampleSize} recent ${a.sampleSize === 1 ? "post" : "posts"} with interactions. More data is needed to compare`
      : `暫時只有 ${a.sampleSize} 篇有互動數據的貼文，需要更多資料先可以比較`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nI found ${a.sampleSize} recent ${a.sampleSize === 1 ? "post" : "posts"} with visible likes and comments for @${a.handle}. That is too small a sample to identify a reliable pattern.${freshnessNote}\n\n**Next step**\nSync again after you publish more posts. A comparison needs at least three recent posts with visible interactions.`
      : `**最近內容表現**\n\n@${a.handle} 暫時只有 ${a.sampleSize} 篇貼文有公開讚好及留言數據，樣本太少，未能判斷穩定嘅表現模式。${freshnessNote}\n\n**下一步**\n發佈多啲內容之後再同步。要比較表現，至少需要 3 篇有公開互動數據嘅近期貼文。`;
  } else {
    performanceHeadline = p.accountsConnected
      ? (en ? "Sync your connected account to see post results" : "同步已連接的社群帳號，查看貼文表現")
      : (en ? "Connect a social account to see what works" : "連接社群帳號，了解邊啲內容表現最好");
    performanceAnswer = en
      ? `**Recent content performance**\n\n${p.accountsConnected ? "Your social account is connected, but there is not enough synced post data to review yet." : "No social account is connected yet. Connect and sync Instagram or Threads first."}\n\nWhen data is available, I will compare recent posts using visible likes and comments and state the sample size and sync time. I will not invent reach, saves or view-through rates.`
      : `**最近內容表現**\n\n${p.accountsConnected ? "你已連接社群帳號，但暫時未有足夠已同步的貼文數據可以檢討。" : "你仲未連接社群帳號。先連接並同步 Instagram 或 Threads。"}\n\n有資料之後，我會根據公開讚好及留言比較近期貼文，同時列明樣本數同同步時間。未提供嘅觸及、珍藏或觀看完成率，我唔會自行填上。`;
  }

  if (a && freshness.state === "stale") performanceHeadline = (en ? "Stale snapshot · " : "快照已過時 · ") + performanceHeadline;

  const f = overview.feedback, latest = f.latest;
  const feedbackNote = latest?.note ? (overview.sample ? SAMPLE_FEEDBACK[latest.note]?.[locale] ?? latest.note : latest.note) : null;
  let feedbackHeadline: string;
  let feedbackAnswer: string;
  let reviewedFeedbackSummary: string | null = null;
  const feedbackSummary = en
    ? `Reviewed ${f.totalReviewed} ${f.totalReviewed === 1 ? "submission" : "submissions"}, with ${f.approved} approved and ${f.rejected} not approved.`
    : `已審核 ${f.totalReviewed} 次提交，${f.approved} 次通過，${f.rejected} 次未通過。`;
  if (latest) {
    const rating = latest.rating !== null ? (en ? ` Rating ${latest.rating}/5.` : ` 評分 ${latest.rating}/5。`) : "";
    const note = feedbackNote ? `\n\n> ${feedbackNote}` : "";
    feedbackHeadline = feedbackNote
      ? (en ? `Latest brand feedback: ${short(feedbackNote, 62)}` : `品牌最新評語：${short(feedbackNote, 34)}`)
      : (en ? `Latest brand rating: ${latest.rating}/5 on ${latest.missionTitle}` : `最近一次品牌評分：${latest.rating}/5，來自「${latest.missionTitle}」`);
    reviewedFeedbackSummary = en
      ? `Review from ${latest.missionTitle}, ${statusLabel(latest.status, true)}.${rating}${note}\n\n${feedbackSummary}${f.averageRating !== null ? ` Average approved rating: ${f.averageRating}/5.` : ""}`
      : `審核紀錄來自「${latest.missionTitle}」，狀態係${statusLabel(latest.status, false)}。${rating}${note}\n\n${feedbackSummary}${f.averageRating !== null ? `已評分通過作品的平均分係 ${f.averageRating}/5。` : ""}`;
    feedbackAnswer = en
      ? `**Brand mission feedback**\n\n${reviewedFeedbackSummary}\n\n**Next step**\nTurn the latest note into a short checklist for your next submission. Check each point before sending, and keep evidence for any claim you make.`
      : `**品牌任務評語**\n\n${reviewedFeedbackSummary}\n\n**下一步**\n將最近呢段評語變成下一次提交前嘅檢查清單，逐項核對。內容提到嘅成效或資歷，只可以引用你核實到嘅證據。`;
  } else {
    feedbackHeadline = en ? "No brand feedback yet. Complete a mission to get specific notes" : "未有品牌評語，完成任務後會整理具體回饋";
    feedbackAnswer = en
      ? `**Brand mission feedback**\n\n${f.totalReviewed ? `There are ${f.totalReviewed} reviewed submissions, but no written comments or quality rating to summarize yet.` : "You have no reviewed mission submissions yet."}\n\n**Next step**\nComplete a mission that fits your interests. Specific reviewer comments can then become a checklist for your next piece.`
      : `**品牌任務評語**\n\n${f.totalReviewed ? `已有 ${f.totalReviewed} 次審核紀錄，但暫時未附上可整理嘅文字評語或品質評分。` : "你仲未有已審核嘅任務提交。"}\n\n**下一步**\n先完成一個適合你嘅任務。收到具體評語之後，可以將佢整理成下一篇內容嘅檢查清單。`;
  }

  if (f.revisions.length) {
    const requestedCount = f.revisions.reduce((total, request) => total + request.changes.length, 0);
    const workItemCount = f.revisions.length;
    const firstTitle = plainSignalText(f.revisions[0].workItemTitle);
    feedbackHeadline = workItemCount === 1
      ? (en ? `${requestedCount} requested ${requestedCount === 1 ? "change" : "changes"} before resubmitting “${short(firstTitle, 42)}”` : `再次提交前要先處理 ${requestedCount} 項修改 · ${short(firstTitle, 34)}`)
      : (en ? `${requestedCount} requested ${requestedCount === 1 ? "change" : "changes"} across ${workItemCount} work items` : `${requestedCount} 項修改 · 涉及 ${workItemCount} 個工作項目`);
    const requests = f.revisions.map((request, index) => {
      const deadline = revisionDeadlineLabel(request.responseDeadline, overview.generatedAt, en);
      const changes = request.changes.map(change => {
        const optional = change.required ? "" : (en ? " · optional" : " · 可選");
        const changeText = growthRevisionChangeText(change.text, overview.sample, locale);
        return `   - **${revisionCategoryLabel(change.category, en)}** · ${plainSignalText(changeText)}${optional}`;
      }).join("\n");
      return `${index + 1}. **${plainSignalText(request.workItemTitle)}** · ${en ? `round ${request.roundNumber}` : `第 ${request.roundNumber} 輪`}${deadline}\n${changes}`;
    }).join("\n\n");
    const revisionSection = en
      ? `**Changes requested before resubmission**\n\nThe reviewer requested ${requestedCount} ${requestedCount === 1 ? "change" : "changes"} on your current submission. These items come directly from the review record. I have not inferred extra themes or hidden requirements.\n\n${requests}\n\n**Next step**\nUpdate the draft against each item, keep evidence for any claim you make, and resubmit only when the listed changes are addressed.`
      : `**再次提交前要處理的修改**\n\n審稿人對你而家嘅提交提出 ${requestedCount} 項修改。以下內容直接來自審核紀錄，我冇自行推斷其他主題或隱藏要求。\n\n${requests}\n\n**下一步**\n逐項對照修改草稿，引用成效或資歷時保留證據。處理好清單入面嘅修改之後再重新提交。`;
    const earlier = reviewedFeedbackSummary
      ? `${en ? "**Earlier reviewed feedback**" : "**之前的已審核回饋**"}\n\n${reviewedFeedbackSummary}`
      : (en ? "No earlier written review feedback is available yet." : "暫時未有其他已審核嘅文字回饋。");
    feedbackAnswer = `**${en ? "Brand mission feedback" : "品牌任務評語"}**\n\n${revisionSection}\n\n${earlier}`;
  }
  const s = overview.sponsor;
  const labels = s.checks.map(check => `${check.done ? "✓" : "○"} ${readinessLabel(check.id, en)}`);
  const sponsorHeadline = s.completed === s.total
    ? (en ? "Your sponsorship profile is ready for review" : "你的品牌合作準備資料已齊全")
    : (en ? `${s.completed} of ${s.total} sponsorship readiness steps complete` : `已完成 ${s.completed}/${s.total} 項品牌合作準備`);
  const sponsorAnswer = en
    ? `**Sponsor readiness**\n\n${s.completed} of ${s.total} sponsorship readiness steps complete.\n\n${labels.join("\n")}\n\n**Next step**\n${focusAction(s.focus, overview, true)}\n\nThis checks how complete your creator profile is. It does not decide mission eligibility or guarantee that a brand will choose you.`
    : `**品牌合作準備**\n\n已完成 ${s.completed}/${s.total} 項品牌合作準備。\n\n${labels.join("\n")}\n\n**下一步**\n${focusAction(s.focus, overview, false)}\n\n呢啲係完善創作者資料嘅建議，唔代表任務資格審批，亦唔保證品牌一定會邀請或選用你。`;

  const signalLocale = locale === "en" ? "en-HK" : "zh-HK";
  const signalItems = overview.signals.state === "available"
    ? overview.signals.items.filter(item => item.locale === signalLocale && !item.stale).slice(0, 3)
    : [];
  let signalsHeadline: string;
  let signalsAnswer: string;
  if (signalItems.length) {
    const regionLabel = signalItems[0].region === "HK" ? (en ? "Hong Kong" : "香港") : signalItems[0].region;
    const samplePrefix = overview.sample ? (en ? "Offline sample · " : "離線示例 · ") : "";
    signalsHeadline = `${samplePrefix}${en ? `${signalItems.length} matching ${regionLabel} signals, including “${short(signalItems[0].label, 30)}”` : `${regionLabel}有 ${signalItems.length} 個相符訊號，包括「${short(signalItems[0].label, 18)}」`}`;
    const facts = signalItems.map((item, index) => {
      const direction = item.direction ? ` · ${en ? item.direction : ({ rising: "走勢上升", steady: "走勢平穩", falling: "走勢回落" } as const)[item.direction]}` : "";
      const sample = item.sampleSize !== null ? (en ? ` · sample ${item.sampleSize.toLocaleString("en-HK")}` : ` · 樣本 ${item.sampleSize.toLocaleString("zh-HK")}`) : "";
      const source = en
        ? `Source ${plainSignalText(item.source.provider)} · ${plainSignalText(item.source.dataset)} · query “${plainSignalText(item.source.query)}”`
        : `來源 ${plainSignalText(item.source.provider)} · ${plainSignalText(item.source.dataset)} · 查詢「${plainSignalText(item.source.query)}」`;
      const limit = item.limitation ? `\n   ${en ? "Limit" : "限制"} · ${plainSignalText(item.limitation)}` : "";
      return `${index + 1}. **${signalKindLabel(item.kind, en)} · ${plainSignalText(item.label)}** · ${signalMeasureLabel(item.measure, en)}${direction}\n   ${source} · ${en ? "window" : "觀察期"} ${signalDate(item.windowStart)} → ${signalDate(item.windowEnd)}${sample} · ${en ? "observed" : "觀察於"} ${signalDate(item.observedAt)}${limit}`;
    }).join("\n\n");
    const boundary = overview.sample
      ? (en ? "These are offline sample signals for reviewing the experience. They are not live market data, a representative Hong Kong survey or verified search demand." : "呢啲係用嚟檢視介面嘅離線示例訊號，唔係即時市場數據、全港代表樣本或已核實搜尋需求。")
      : (en ? "These figures come from the named source and window. A topic or keyword appearing in the feed does not prove it will perform for your account." : "以上數字只來自所列來源同觀察期。內容出現在訊號來源，唔代表一定會為你帶來表現。");
    signalsAnswer = en
      ? `**Trends and keywords**\n\n${facts}\n\n**Why these fit you**\nFiltered to your stated creator interests, interface language and ${regionLabel} signals. Each figure keeps its source metric and unit. Mention counts are not search volume. A missing direction stays unknown.\n\n**Try one next step**\nPick one signal you can connect to something real you have seen or made. Answer the audience question in a short post using your own footage, then compare visible likes and comments with your usual posts. Do not promise results or turn a sample keyword into an endorsement claim.\n\n${boundary}`
      : `**趨勢與關鍵字**\n\n${facts}\n\n**點解適合你**\n已按你設定嘅創作範疇、介面語言同${regionLabel}地區訊號篩選。每項數字保留來源自己嘅指標同單位：提及次數唔等於搜尋量，來源冇提供走勢方向就保持未知。\n\n**試一步**\n揀一個你真係見過或做得到嘅訊號，用自己拍嘅畫面回答入面嘅受眾提問，再同平時貼文嘅公開讚好及留言比較。唔好承諾成效，亦唔好將示例關鍵字當成品牌背書。\n\n${boundary}`;
  } else {
    signalsHeadline = en ? "No current source-qualified trend signals match your profile yet" : "暫時未有符合你創作範疇同地區嘅趨勢訊號";
    signalsAnswer = en
      ? "**Trends and keywords**\n\nNo fresh, source-qualified signals match your creator profile yet. I will not fill the gap with generic hashtags or invented search volumes."
      : "**趨勢與關鍵字**\n\n暫時未有新鮮、附來源而且符合你創作範疇嘅訊號。我唔會用通用標籤或者虛構搜尋量填補空白。";
  }
  return {
    performance: {
      label: en ? "Recent performance" : "最近內容表現", headline: performanceHeadline, answer: performanceAnswer,
      prompt: en ? "What's working in my recent content?" : "我最近邊啲內容表現最好？",
    },
    feedback: {
      label: en ? "Brand feedback" : "品牌任務評語", headline: feedbackHeadline, answer: feedbackAnswer,
      prompt: en ? "What feedback have brands given me, and what should I improve?" : "品牌給我咩評語？我應該改善邊一點？",
    },
    sponsor: {
      label: en ? "Sponsor readiness" : "品牌合作準備", headline: sponsorHeadline, answer: sponsorAnswer,
      prompt: en ? "How ready am I for a brand sponsorship, and what should I do next?" : "我準備好接品牌贊助未？下一步應該做咩？",
    },
    signals: {
      label: en ? "Trends & keywords" : "趨勢與關鍵字", headline: signalsHeadline, answer: signalsAnswer,
      prompt: en ? "Which trends, topics and keywords are worth testing for me right now?" : "而家有咩趨勢、熱門話題同關鍵字值得我試？",
    },
  };
}
