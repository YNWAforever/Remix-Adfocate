import type { CampaignContext } from "@/lib/planning/campaignContext";

type Translate = (zh: string, en: string) => string;
type DeliverableKind = "caption" | "reel" | "shot-list" | "carousel" | "invitation" | "generic";

type CampaignBriefTemplates = {
  direction: string;
  deliverables: string[];
  keyFacts: string;
  includesShotList: boolean;
};

function deliverableKind(label: string): DeliverableKind {
  const value = label.trim().toLowerCase();
  if (/^(?:captions?|post copy|文案|貼文(?:文案)?|開場文案)$/.test(value)) return "caption";
  if (/^(?:30[- ]second\s+reel(?:\s+script)?|reel\s+script|short[- ]video\s+script|video\s+script|30\s*秒短片|短片腳本|短片)$/.test(value)) return "reel";
  if (/^(?:shot list|filming checklist|拍攝清單|拍攝大綱)$/.test(value)) return "shot-list";
  if (/^(?:carousel|輪播(?:貼文)?)$/.test(value)) return "carousel";
  if (/^(?:invitation(?: draft| message| copy)?|邀請(?:訊息|內容|文案))$/.test(value)) return "invitation";
  return "generic";
}

function bulletList(values: readonly string[]) {
  return values.map(value => `• ${value}`).join("\n");
}

function deliverableText(kind: DeliverableKind, label: string, campaign: CampaignContext, tx: Translate): string {
  if (kind === "caption") return tx(
    `${label}\n1. 用一個真實細節開場，讓「${campaign.audience}」想知道更多。\n`
      + `2. 連到「${campaign.objective}」，說明為甚麼值得留意。\n`
      + "3. 用問題收尾，邀請受眾分享經驗。\n只寫已確認的資料；未驗證的成效不填數字。",
    `${label}\n1. Open with one real detail that makes ${campaign.audience} want to know more.\n`
      + `2. Connect it to the goal: ${campaign.objective}.\n`
      + "3. End with a question that invites the audience to share their experience.\nUse only confirmed details. Leave unverified results unknown.",
  );
  if (kind === "reel") return tx(
    `${label}\n• 開場：拍下「${campaign.title}」的一個真實細節。\n`
      + "• 中段：示範一個可見步驟或真實體驗，讓受眾知道重點。\n"
      + "• 結尾：回到開場畫面，重述目標並問一個問題。\n"
      + "• 鏡頭：細節近鏡、環境、體驗或合作披露。只拍已確認的內容。",
    `${label}\n• Opening: Show one real detail from ${campaign.title}.\n`
      + "• Middle: Show one visible step or genuine experience that explains the point.\n"
      + "• Ending: Return to the opening shot, restate the goal, and ask a question.\n"
      + "• Shots: close-up detail, context, experience or collaboration disclosure. Film only confirmed details.",
  );
  if (kind === "shot-list") return tx(
    `${label}\n1. 「${campaign.title}」環境全景\n2. 產品或服務細節近鏡\n3. 真實體驗與受眾情境\n4. 適用時清楚標示合作關係\n提交前再對照任務要求。`,
    `${label}\n1. Establishing shot of ${campaign.title}\n2. Product or service detail close-up\n3. Genuine experience and audience context\n4. Clear collaboration disclosure when applicable\nCheck the mission requirements before submitting.`,
  );
  if (kind === "carousel") return tx(
    `${label}\n1. 封面：用「${campaign.title}」一個已確認細節\n2. 交代「${campaign.audience}」的情境\n`
      + "3–5. 每頁一個重點；有來源的資料才填數字\n6. 重述目標並問一個問題",
    `${label}\n1. Cover: one confirmed detail from ${campaign.title}\n2. Context for ${campaign.audience}\n`
      + "3–5. One point per card; include numbers only when sourced\n6. Restate the goal and ask one question",
  );
  if (kind === "invitation") return tx(
    `${label}\n• 直接稱呼「${campaign.audience}」。\n• 清楚交代已確認的目的：${campaign.objective}\n`
      + `• 只列已確認的安排${campaign.deadline ? `與截止日期 ${campaign.deadline}` : "；未知日期留空待確認"}。\n`
      + "• 用一個清晰回覆步驟收尾。發送前先核對完整名單。",
    `${label}\n• Address ${campaign.audience} directly.\n• State the confirmed purpose: ${campaign.objective}\n`
      + `• Include only confirmed arrangements${campaign.deadline ? ` and the deadline ${campaign.deadline}` : "; leave unknown dates for confirmation"}.\n`
      + "• Close with one clear reply step. Review the recipient list before sending.",
  );
  return tx(
    `${label}\n• 受眾：${campaign.audience}\n• 目標：${campaign.objective}\n• 只使用已確認的資料，寫明一個清晰下一步。\n• 先完成最小可用版本，再補充細節。`,
    `${label}\n• Audience: ${campaign.audience}\n• Goal: ${campaign.objective}\n• Use only confirmed details and state one clear next step.\n• Draft the smallest useful version before adding detail.`,
  );
}

/** Editable starter text for a confirmed campaign. Every section remains an unsaved draft. */
export function buildCampaignBriefTemplates(campaign: CampaignContext, tx: Translate): CampaignBriefTemplates {
  const direction = tx(
    `活動方向：${campaign.title}\n目標：${campaign.objective}\n受眾：${campaign.audience}`
      + `${campaign.deadline ? `\n截止日期：${campaign.deadline}` : ""}\n先用真實體驗交代觀眾想知道的問題。`,
    `Campaign direction: ${campaign.title}\nGoal: ${campaign.objective}\nAudience: ${campaign.audience}`
      + `${campaign.deadline ? `\nDeadline: ${campaign.deadline}` : ""}\nStart with a real experience and the audience's question.`,
  );
  const kinds = campaign.deliverables.map(deliverableKind);
  const keyFacts = campaign.keyFacts.length
    ? tx(`重要資料\n${bulletList(campaign.keyFacts)}`, `Key facts\n${bulletList(campaign.keyFacts)}`)
    : "";
  return {
    direction,
    deliverables: campaign.deliverables.map((label, index) => deliverableText(kinds[index], label, campaign, tx)),
    keyFacts,
    includesShotList: kinds.includes("shot-list"),
  };
}
