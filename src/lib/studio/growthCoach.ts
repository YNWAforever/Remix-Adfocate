/** Read-only creator guidance derived from stored social snapshots and reviewed missions. */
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
export type GrowthCoachInput = Readonly<{
  sample: boolean;
  generatedAt: string;
  level: string;
  categories: readonly string[];
  accounts: readonly GrowthCoachAccount[];
  reviews: readonly GrowthCoachReview[];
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
}>;
export type GrowthCoachPerformance = Readonly<{
  state: "pattern" | "steady" | "limited" | "unavailable";
  accountsConnected: number;
  featured: GrowthPerformanceEvidence | null;
}>;
export type GrowthCoachFeedback = Readonly<{
  state: "available" | "empty";
  totalReviewed: number;
  approved: number;
  rejected: number;
  averageRating: number | null;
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
}>;

const PLATFORMS: readonly GrowthCoachPlatform[] = ["instagram", "threads"];
const SYNC_STATES: readonly GrowthCoachSyncStatus[] = ["pending", "synced", "stale", "failed", "rate_limited"];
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

function performanceFrom(accounts: readonly GrowthCoachAccount[]): GrowthCoachPerformance {
  const cleanAccounts = accounts.map(cleanAccount).filter((account): account is GrowthCoachAccount => account !== null);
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
  const state: GrowthCoachPerformance["state"] = picked.posts.length < 3 ? "limited" : top.interactions > center ? "pattern" : "steady";
  return {
    state, accountsConnected: cleanAccounts.length,
    featured: {
      platform: picked.account.platform, handle: picked.account.handle, ownerVerified: picked.account.ownerVerified,
      syncStatus: picked.account.syncStatus, syncedAt: picked.account.apiSyncedAt!, followerCount: picked.account.followerCount,
      engagementRate: picked.account.engagementRate, sampleSize: picked.posts.length,
      topPost: { postedAt: top.postedAt, likes: top.likes, comments: top.comments, interactions: top.interactions },
      medianInteractions: center,
    },
  };
}

function feedbackFrom(reviews: readonly GrowthCoachReview[]): GrowthCoachFeedback {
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
    state: latest ? "available" : "empty", totalReviewed: rows.length,
    approved: rows.filter(row => row.status === "approved").length,
    rejected: rows.filter(row => row.status === "rejected").length,
    averageRating: ratings.length ? round(ratings.reduce((total, value) => total + value, 0) / ratings.length) : null,
    latest: latest ? { missionTitle: latest.missionTitle, status: latest.status, rating: latest.rating, note: latest.note, reviewedAt: latest.reviewedAt } : null,
  };
}

function sponsorFrom(accounts: readonly GrowthCoachAccount[], categories: readonly string[],
  feedback: GrowthCoachFeedback, performance: GrowthCoachPerformance): GrowthCoachSponsor {
  const checks = [
    { id: "social" as const, done: accounts.some(account => account.ownerVerified === true) },
    { id: "profile" as const, done: categories.some(value => clean(value, 60).length > 0) },
    { id: "proof" as const, done: feedback.approved > 0 },
    { id: "performance" as const, done: performance.featured !== null && performance.featured.sampleSize >= 3 },
  ];
  return { checks, completed: checks.filter(check => check.done).length, total: checks.length, focus: checks.find(check => !check.done)?.id ?? null };
}

export function buildCreatorGrowthOverview(input: GrowthCoachInput): CreatorGrowthOverview {
  const accounts = input.accounts.map(cleanAccount).filter((account): account is GrowthCoachAccount => account !== null);
  const performance = performanceFrom(accounts);
  const feedback = feedbackFrom(input.reviews);
  return {
    sample: input.sample === true, generatedAt: timestamp(input.generatedAt) ?? new Date(0).toISOString(),
    performance, feedback, sponsor: sponsorFrom(accounts, input.categories, feedback, performance),
  };
}

export type GrowthCoachTopic = "performance" | "feedback" | "sponsor";
export type GrowthCoachLocale = "zh-HK" | "en";
export type GrowthCoachCopy = Readonly<Record<GrowthCoachTopic, Readonly<{ label: string; headline: string; prompt: string; answer: string }>>>;

export function detectGrowthCoachTopic(message: string): GrowthCoachTopic | null {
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

/** One deterministic wording source for the welcome card and scripted preview replies. */
export function growthCoachCopy(overview: CreatorGrowthOverview, locale: GrowthCoachLocale): GrowthCoachCopy {
  const en = locale === "en";
  const p = overview.performance, a = p.featured;
  const staleNote = a && a.syncStatus !== "synced"
    ? (en ? `\n\nThe last refresh state is ${a.syncStatus.replace(/_/g, " ")}. These figures come from the last successful snapshot at ${a.syncedAt.slice(0, 10)}.` : `\n\n最近一次更新狀態係 ${a.syncStatus}。以上數字來自 ${a.syncedAt.slice(0, 10)} 最後一次成功同步嘅快照。`)
    : "";
  let performanceHeadline: string;
  let performanceAnswer: string;
  if (p.state === "pattern" && a) {
    performanceHeadline = en
      ? `Your top recent post had ${a.topPost.interactions} likes and comments combined`
      : `最近最高一篇有 ${a.topPost.interactions} 次讚好及留言`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nThe latest synced sample from @${a.handle} covers ${a.sampleSize} posts. Your highest post had ${a.topPost.likes} likes and ${a.topPost.comments} comments, or ${a.topPost.interactions} public interactions combined.\n\nYour typical post in this sample had ${a.medianInteractions} public interactions. These figures only include visible likes and comments. The snapshot does not include views, shares or saves.${staleNote}\n\n**Next step**\nLook back at the comments on your strongest post. Choose one question people actually asked there and test a follow-up that answers it. Change one element next time and compare the same visible interactions.`
      : `**最近內容表現**\n\n@${a.handle} 最近同步的樣本有 ${a.sampleSize} 篇貼文。表現最高的一篇有 ${a.topPost.likes} 個讚好及 ${a.topPost.comments} 個留言，合共 ${a.topPost.interactions} 次公開互動。\n\n同一批樣本的中位數係 ${a.medianInteractions} 次公開互動。呢個數字只計公開讚好及留言，快照未提供觀看次數、分享或珍藏。${staleNote}\n\n**下一步**\n回看最高互動嗰篇嘅留言，揀一個觀眾真係問過嘅問題，試下下一篇直接回答。下次只改一個元素，再比較同類貼文嘅公開互動。`;
  } else if (p.state === "steady" && a) {
    performanceHeadline = en
      ? `Your ${a.sampleSize} recent posts are performing similarly`
      : `最近 ${a.sampleSize} 篇貼文的互動表現接近`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nAcross the latest synced sample from @${a.handle}, the highest post had ${a.topPost.interactions} likes and comments combined. The median was ${a.medianInteractions}, so no single post stands clearly apart yet.\n\n**Next step**\nTry one small change in your next post, such as a clearer opening or a direct question. Compare visible likes and comments with this sample of ${a.sampleSize} posts.\n\nThese figures only include public likes and comments. The snapshot does not include views, shares or saves.${staleNote}`
      : `**最近內容表現**\n\n@${a.handle} 最近同步的 ${a.sampleSize} 篇樣本中，最高一篇有 ${a.topPost.interactions} 次讚好及留言，中位數係 ${a.medianInteractions} 次，暫時未見單一貼文明顯拋離其他內容。\n\n**下一步**\n下一篇試一個小改動，例如更清楚的開場或直接問觀眾一個問題。再同呢 ${a.sampleSize} 篇樣本比較公開讚好及留言。\n\n呢個數字只計公開讚好及留言，快照未提供觀看次數、分享或珍藏。${staleNote}`;
  } else if (p.state === "limited" && a) {
    performanceHeadline = en
      ? `${a.sampleSize} recent ${a.sampleSize === 1 ? "post" : "posts"} with interactions. More data is needed to compare`
      : `暫時只有 ${a.sampleSize} 篇有互動數據的貼文，需要更多資料先可以比較`;
    performanceAnswer = en
      ? `**Recent content performance**\n\nI found ${a.sampleSize} recent ${a.sampleSize === 1 ? "post" : "posts"} with visible likes and comments for @${a.handle}. That is too small a sample to identify a reliable pattern.${staleNote}\n\n**Next step**\nSync again after you publish more posts. A comparison needs at least three recent posts with visible interactions.`
      : `**最近內容表現**\n\n@${a.handle} 暫時只有 ${a.sampleSize} 篇貼文有公開讚好及留言數據，樣本太少，未能判斷穩定嘅表現模式。${staleNote}\n\n**下一步**\n發佈多啲內容之後再同步。要比較表現，至少需要 3 篇有公開互動數據嘅近期貼文。`;
  } else {
    performanceHeadline = en ? "Connect a social account to see what works" : "連接社群帳號，了解邊啲內容表現最好";
    performanceAnswer = en
      ? `**Recent content performance**\n\n${p.accountsConnected ? "Your social account is connected, but there is not enough synced post data to review yet." : "No social account is connected yet. Connect and sync Instagram or Threads first."}\n\nWhen data is available, I will compare recent posts using visible likes and comments and state the sample size and sync time. I will not invent reach, saves or view-through rates.`
      : `**最近內容表現**\n\n${p.accountsConnected ? "你已連接社群帳號，但暫時未有足夠已同步的貼文數據可以檢討。" : "你仲未連接社群帳號。先連接並同步 Instagram 或 Threads。"}\n\n有資料之後，我會根據公開讚好及留言比較近期貼文，同時列明樣本數同同步時間。未提供嘅觸及、珍藏或觀看完成率，我唔會自行填上。`;
  }

  const f = overview.feedback, latest = f.latest;
  const feedbackNote = latest?.note ? (overview.sample ? SAMPLE_FEEDBACK[latest.note]?.[locale] ?? latest.note : latest.note) : null;
  let feedbackHeadline: string;
  let feedbackAnswer: string;
  const feedbackSummary = en
    ? `Reviewed ${f.totalReviewed} ${f.totalReviewed === 1 ? "submission" : "submissions"}, with ${f.approved} approved and ${f.rejected} not approved.`
    : `已審核 ${f.totalReviewed} 次提交，${f.approved} 次通過，${f.rejected} 次未通過。`;
  if (latest) {
    const rating = latest.rating !== null ? (en ? ` Rating ${latest.rating}/5.` : ` 評分 ${latest.rating}/5。`) : "";
    const note = feedbackNote ? `\n\n> ${feedbackNote}` : "";
    feedbackHeadline = feedbackNote
      ? (en ? `Latest brand feedback: ${short(feedbackNote, 62)}` : `品牌最新評語：${short(feedbackNote, 34)}`)
      : (en ? `Latest brand rating: ${latest.rating}/5 on ${latest.missionTitle}` : `最近一次品牌評分：${latest.rating}/5，來自「${latest.missionTitle}」`);
    feedbackAnswer = en
      ? `**Brand mission feedback**\n\nLatest review: ${latest.missionTitle}, ${statusLabel(latest.status, true)}.${rating}${note}\n\n${feedbackSummary}${f.averageRating !== null ? ` Average approved rating: ${f.averageRating}/5.` : ""}\n\n**Next step**\nTurn the latest note into a short checklist for your next submission. Check each point before sending, and keep evidence for any claim you make.`
      : `**品牌任務評語**\n\n最近一次評語來自「${latest.missionTitle}」，狀態係${statusLabel(latest.status, false)}。${rating}${note}\n\n${feedbackSummary}${f.averageRating !== null ? `已評分通過作品的平均分係 ${f.averageRating}/5。` : ""}\n\n**下一步**\n將最近呢段評語變成下一次提交前嘅檢查清單，逐項核對。內容提到嘅成效或資歷，只可以引用你核實到嘅證據。`;
  } else {
    feedbackHeadline = en ? "No brand feedback yet. Complete a mission to get specific notes" : "未有品牌評語，完成任務後會整理具體回饋";
    feedbackAnswer = en
      ? `**Brand mission feedback**\n\n${f.totalReviewed ? `There are ${f.totalReviewed} reviewed submissions, but no written comments or quality rating to summarize yet.` : "You have no reviewed mission submissions yet."}\n\n**Next step**\nComplete a mission that fits your interests. Specific reviewer comments can then become a checklist for your next piece.`
      : `**品牌任務評語**\n\n${f.totalReviewed ? `已有 ${f.totalReviewed} 次審核紀錄，但暫時未附上可整理嘅文字評語或品質評分。` : "你仲未有已審核嘅任務提交。"}\n\n**下一步**\n先完成一個適合你嘅任務。收到具體評語之後，可以將佢整理成下一篇內容嘅檢查清單。`;
  }

  const s = overview.sponsor;
  const labels = s.checks.map(check => `${check.done ? "✓" : "○"} ${readinessLabel(check.id, en)}`);
  const sponsorHeadline = s.completed === s.total
    ? (en ? "Your sponsorship profile is ready for review" : "你的品牌合作準備資料已齊全")
    : (en ? `${s.completed} of ${s.total} sponsorship readiness steps complete` : `已完成 ${s.completed}/${s.total} 項品牌合作準備`);
  const sponsorAnswer = en
    ? `**Sponsor readiness**\n\n${s.completed} of ${s.total} sponsorship readiness steps complete.\n\n${labels.join("\n")}\n\n**Next step**\n${focusAction(s.focus, overview, true)}\n\nThis checks how complete your creator profile is. It does not decide mission eligibility or guarantee that a brand will choose you.`
    : `**品牌合作準備**\n\n已完成 ${s.completed}/${s.total} 項品牌合作準備。\n\n${labels.join("\n")}\n\n**下一步**\n${focusAction(s.focus, overview, false)}\n\n呢啲係完善創作者資料嘅建議，唔代表任務資格審批，亦唔保證品牌一定會邀請或選用你。`;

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
  };
}
