import { useI18n } from "@/lib/i18n";

/** Bilingual [zh, en] labels for staff screens. Keys are the server's enum values; never show the raw value. */
export type Pair = readonly [zh: string, en: string];

export const REVIEW_STATUS_LABELS: Record<string, Pair> = {
  all: ["全部", "All"],
  needs_review: ["待審核", "Needs review"],
  approved: ["已核准", "Approved"],
  flagged: ["已標記", "Flagged"],
};

export const RISK_LABELS: Record<string, Pair> = {
  all: ["全部", "All"],
  unknown: ["未評估", "Unknown"],
  low: ["低", "Low"],
  medium: ["中", "Medium"],
  high: ["高", "High"],
};

export const CREATOR_SORT_LABELS: Record<string, Pair> = {
  last_activity: ["最近活動", "Last activity"],
  trust_score: ["信任分數", "Trust score"],
  level: ["等級", "Level"],
  social_freshness: ["社交資料更新時間", "Social data freshness"],
};

export const SHORTLIST_STATUS_LABELS: Record<string, Pair> = {
  shortlisted: ["已入選", "Shortlisted"],
  invited: ["已邀請", "Invited"],
  accepted: ["已接受", "Accepted"],
  declined: ["已婉拒", "Declined"],
  dismissed: ["已略過", "Dismissed"],
};

export const SOCIAL_LABELS: Record<string, Pair> = {
  "API-synced": ["已透過 API 同步", "API-synced"],
  "Not synced": ["未同步", "Not synced"],
  "Ownership verified": ["已核實帳戶擁有權", "Ownership verified"],
  "Ownership not verified": ["未核實帳戶擁有權", "Ownership not verified"],
};

export const SCORE_LABELS: Record<string, Pair> = {
  trust: ["信任", "Trust"],
  content: ["內容", "Content"],
  influence: ["影響力", "Influence"],
  brandSafety: ["品牌安全", "Brand safety"],
  reliability: ["可靠度", "Reliability"],
};

export const CONTENT_STATUS_LABELS: Record<string, Pair> = {
  all: ["全部", "All"],
  draft: ["草稿", "Draft"],
  scheduled: ["已排程", "Scheduled"],
  published: ["已發佈", "Published"],
  archived: ["已封存", "Archived"],
};

export const CONTENT_KIND_LABELS: Record<string, Pair> = {
  article: ["文章", "Article"],
  announcement: ["公告", "Announcement"],
  guide_doc: ["指南", "Guide doc"],
  track: ["學習路線", "Track"],
  playbook: ["實戰手冊", "Playbook"],
  resource: ["資源", "Resource"],
};

/** Creator participation status in mission history. */
export const PARTICIPATION_STATUS_LABELS: Record<string, Pair> = {
  applied: ["已申請", "Applied"],
  joined: ["已參加", "Joined"],
  submitted: ["已交稿", "Submitted"],
  under_review: ["審核中", "Under review"],
  approved: ["已核准", "Approved"],
  rejected: ["未獲接納", "Rejected"],
  expired: ["已過期", "Expired"],
  declined: ["已婉拒", "Declined"],
  unknown: ["未知", "Unknown"],
};

/** Publication proof review state. */
export const PROOF_STATE_LABELS: Record<string, Pair> = {
  awaiting_review: ["待審核", "Awaiting review"],
  correction_requested: ["已要求修正", "Correction requested"],
  in_review: ["審核中", "In review"],
  verified: ["已核實", "Verified"],
};

/** Event names written to operator_audit_events (creator detail timeline). */
export const AUDIT_EVENT_LABELS: Record<string, Pair> = {
  "application.decided": ["已處理任務申請", "Application decided"],
  "creator_note.created": ["新增內部備註", "Internal note added"],
  "creator_review.updated": ["更新創作者審核", "Creator review updated"],
  "legacy_evidence.correction_requested": ["要求修正作品網址", "Work URL correction requested"],
  "mission_shortlist.created": ["加入任務入選名單", "Added to mission shortlist"],
  "mission_shortlist.updated": ["更新任務入選狀態", "Mission shortlist updated"],
  "reward.settled": ["獎勵已結算", "Reward settled"],
  "submission.approved": ["作品已核准", "Submission approved"],
  "submission.rejected": ["作品未獲接納", "Submission rejected"],
  unknown_event: ["未知事件", "Unknown event"],
};

/** Picks the zh or en string for the current language. */
export function useAdminText() {
  const { lang } = useI18n();
  const tx = (zh: string, en: string) => (lang === "en" ? en : zh);
  const label = (map: Record<string, Pair>, value: string) => {
    const pair = map[value];
    return pair ? tx(pair[0], pair[1]) : value;
  };
  return { tx, label, lang };
}
