import { growthPerformanceFreshness, type CreatorGrowthOverview, type GrowthCoachLocale } from "./growthCoach.js";

export type SponsorEvidenceId = "social" | "categories" | "missions" | "performance";
export type SponsorEvidenceState = "ready" | "missing" | "stale";
export type SponsorEvidenceItem = Readonly<{ id: SponsorEvidenceId; state: SponsorEvidenceState; label: string; detail: string }>;
export type SponsorKit = Readonly<{
  intro: string;
  evidence: readonly SponsorEvidenceItem[];
  concerns: readonly SponsorEvidenceItem[];
  shareReady: boolean;
  disclaimer: string;
}>;

function platformLabel(platform: "instagram" | "threads", en: boolean): string {
  if (platform === "instagram") return "Instagram";
  return en ? "Threads" : "Threads";
}
function count(value: number, en: boolean): string { return value.toLocaleString(en ? "en-HK" : "zh-HK"); }

/** Builds an editable outreach request from the creator's current introduction. Never sends or contacts a brand. */
export function sponsorOutreachPrompt(intro: string, locale: GrowthCoachLocale, concerns: readonly string[] = []): string | null {
  const current = intro.trim();
  if (!current) return null;
  const en = locale === "en";
  const gaps = [...new Set(concerns.map(value => Array.from(value.trim()).slice(0, 80).join("")).filter(Boolean))].slice(0, 6);
  const gapLine = gaps.length
    ? en
      ? `\nUnresolved evidence gaps: ${gaps.join("; ")}. Do not claim these are complete or invent details to fill them.`
      : `\n尚未齊備嘅證明：${gaps.join("、")}。唔好當呢啲證明已完成，亦唔好自行補上資料。`
    : "";
  return en
    ? `Help me draft a short, honest sponsor outreach message in Creator Studio. Ask me for the target brand and collaboration goal before adding details. Use only the sponsor introduction below and do not invent rates, budgets, audience size, performance results or guarantees. I will review and send the message myself.${gapLine}\n\nSponsor introduction:\n${current}`
    : `請幫我寫一段簡短、真實嘅品牌合作邀請訊息，先問我目標品牌同合作目的。只使用以下品牌合作簡介嘅資料，唔好自行加入收費、預算、受眾規模、成效或保證。我會自己核對同發送。${gapLine}\n\n品牌合作簡介：\n${current}`;
}
/**
 * Builds an editable introduction from only verified, fresh overview facts.
 * Missing and stale evidence is surfaced to the creator and omitted from the draft.
 */
export function buildSponsorKit(overview: CreatorGrowthOverview, locale: GrowthCoachLocale): SponsorKit {
  const en = locale === "en";
  const tx = (english: string, chinese: string) => en ? english : chinese;
  const sponsor = overview.sponsor, featured = overview.performance.featured, feedback = overview.feedback;
  const verifiedSocial = sponsor.checks.find(check => check.id === "social")?.done === true;
  const categoryReady = sponsor.categories.length > 0;
  const missionReady = feedback.approved > 0;
  const performanceCheck = sponsor.checks.find(check => check.id === "performance")?.done === true;
  const freshness = growthPerformanceFreshness(overview);
  const performanceReady = performanceCheck && featured !== null && featured.sampleSize >= 3 && freshness.state === "fresh";

  const social: SponsorEvidenceItem = verifiedSocial
    ? { id: "social", state: "ready", label: tx("Verified social account", "已驗證社群帳號"), detail: featured?.ownerVerified ? tx(`Verified ${platformLabel(featured.platform, true)} account @${featured.handle}.`, `已驗證 @${featured.handle} 嘅 ${platformLabel(featured.platform, false)} 帳號。`) : tx("A verified social account is on file.", "帳戶資料已有已驗證社群帳號。") }
    : { id: "social", state: "missing", label: tx("Verified social account", "已驗證社群帳號"), detail: tx("No verified social account is ready to cite.", "暫時未有已驗證社群帳號可以引用。") };
  const categories: SponsorEvidenceItem = categoryReady
    ? { id: "categories", state: "ready", label: tx("Creator categories", "創作範疇"), detail: sponsor.categories.join(en ? ", " : "、") }
    : { id: "categories", state: "missing", label: tx("Creator categories", "創作範疇"), detail: tx("Add the categories you actually create for in brand settings.", "喺品牌設定加入你真係會創作嘅內容範疇。") };
  const missions: SponsorEvidenceItem = missionReady
    ? { id: "missions", state: "ready", label: tx("Approved brand missions", "已通過品牌任務"), detail: tx(`${feedback.approved} approved ${feedback.approved === 1 ? "mission" : "missions"}${feedback.averageRating !== null ? ` · average approved rating ${feedback.averageRating}/5` : ""}.`, `${feedback.approved} 次已通過品牌任務${feedback.averageRating !== null ? `，已評分通過作品平均分 ${feedback.averageRating}/5` : ""}。`) }
    : { id: "missions", state: "missing", label: tx("Approved brand missions", "已通過品牌任務"), detail: tx("Complete a suitable brand mission and earn an approved record before citing mission proof.", "先完成合適品牌任務並取得通過紀錄，先可以引用品牌任務證明。") };
  const performance: SponsorEvidenceItem = performanceReady && featured
    ? { id: "performance", state: "ready", label: tx("Recent visible performance", "近期公開互動表現"), detail: tx(`${featured.sampleSize} recent posts with visible likes and comments · median ${count(featured.medianInteractions, true)} · highest ${count(featured.topPost.interactions, true)}.`, `近期 ${featured.sampleSize} 篇貼文有公開讚好及留言，中位數 ${count(featured.medianInteractions, false)} 次，最高 ${count(featured.topPost.interactions, false)} 次。`) }
    : featured && freshness.state === "stale"
      ? { id: "performance", state: "stale", label: tx("Recent visible performance", "近期公開互動表現"), detail: tx("The stored performance snapshot is stale. Sync again before citing its figures in a sponsor introduction.", "現有表現快照已過時，喺品牌簡介引用數字之前請再同步一次。") }
      : { id: "performance", state: "missing", label: tx("Recent visible performance", "近期公開互動表現"), detail: tx("At least three recent posts with visible likes and comments are needed before citing a comparison.", "最少要有三篇近期貼文同時有公開讚好同留言，先可以引用比較數字。") };
  const evidence: SponsorEvidenceItem[] = [social, categories, missions, performance];
  const concerns = evidence.filter(item => item.state !== "ready");

  const sentences: string[] = [];
  if (categoryReady) sentences.push(tx(`I create content about ${sponsor.categories.join(", ")}.`, `我主要創作${sponsor.categories.join("、")}內容。`));
  if (social.state === "ready") sentences.push(featured?.ownerVerified
    ? tx(`My verified ${platformLabel(featured.platform, true)} account is @${featured.handle}.`, `我嘅 ${platformLabel(featured.platform, false)} 帳號 @${featured.handle} 已經驗證。`)
    : tx("My social account ownership has been verified.", "我嘅社群帳號擁有權已經驗證。"));
  if (missionReady) sentences.push(tx(`I have ${feedback.approved} approved brand ${feedback.approved === 1 ? "mission" : "missions"}${feedback.averageRating !== null ? `, with an average approved quality rating of ${feedback.averageRating}/5` : ""}.`, `我有 ${feedback.approved} 次已通過品牌任務${feedback.averageRating !== null ? `，已評分通過作品平均分係 ${feedback.averageRating}/5` : ""}。`));
  if (performanceReady && featured) sentences.push(tx(`Across ${featured.sampleSize} recent posts with visible likes and comments, my median is ${count(featured.medianInteractions, true)} public interactions and my highest post has ${count(featured.topPost.interactions, true)}. These figures count visible likes and comments only.`, `最近有公開讚好及留言嘅 ${featured.sampleSize} 篇貼文入面，互動中位數係 ${count(featured.medianInteractions, false)} 次，最高一篇有 ${count(featured.topPost.interactions, false)} 次。以上只計公開讚好同留言。`));
  if (!sentences.length) sentences.push(tx("I am building my creator profile and will only add verified results here.", "我正建立創作者資料，呢度只會加入已核實嘅成果。"));

  return {
    intro: sentences.join(en ? " " : ""), evidence, concerns, shareReady: concerns.length === 0,
    disclaimer: tx("Prepared from your own profile and fresh visible performance data. Brands still decide whom to invite or sponsor. This kit does not guarantee selection and does not include private account data.", "呢份簡介只根據你自己嘅資料同新鮮嘅公開表現數據整理。品牌仍然自行決定邀請或者贊助邊位創作者，呢份簡介唔保證獲選，亦唔包括私人帳戶資料。"),
  };
}