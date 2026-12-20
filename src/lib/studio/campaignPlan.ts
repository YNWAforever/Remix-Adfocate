import type { CampaignContext } from "@/lib/planning/campaignContext";
import { campaignHookIssue, normalizeCampaignHook } from "./campaignHooks.js";

export const CAMPAIGN_PLAN_LIMITS = Object.freeze({
  steps: 8,
  step: 140,
});

export const CAMPAIGN_NEXT_REQUEST_LIMITS = Object.freeze({
  request: 500,
});

export type CampaignPlanLocale = "en" | "zh";

export type CampaignPlanStep = Readonly<{
  id: string;
  text: string;
  done: boolean;
}>;

export type CampaignPlanDraft = Readonly<{
  steps: readonly CampaignPlanStep[];
}>;

export type CampaignPlanReference = Readonly<{
  campaignId: string;
  campaignVersion: string;
  campaignTitle: string;
}>;

export type CampaignPlan = Readonly<{
  id: string;
  threadId: string;
  brandId: string | null;
  campaignId: string;
  campaignVersion: string;
  campaignTitle: string;
  revision: number;
  steps: readonly CampaignPlanStep[];
  updatedAt: string;
}>;

/** Tab-local preview preference bound to one confirmed plan and campaign version. */
export type CampaignPlanDirection = Readonly<{
  planId: string;
  campaignVersion: string;
  angle: string;
  hook: string | null;
}>;

export type CampaignPlanClient = {
  current(threadId: string): CampaignPlan | null;
  isDismissed(threadId: string, campaignVersion: string): boolean;
  dismiss(threadId: string, campaignVersion: string): void;
  restoreDismissal(threadId: string, campaignVersion: string): void;
  save(input: {
    threadId: string;
    brandId: string | null;
    expectedRevision: number;
    reference: CampaignPlanReference;
    draft: CampaignPlanDraft;
  }): CampaignPlan;
  toggle(input: {
    threadId: string;
    expectedRevision: number;
    stepId: string;
    done: boolean;
  }): CampaignPlan;
  remove(input: { threadId: string; expectedRevision: number }): void;
  isPlanMinimized(threadId: string, planId: string, campaignVersion: string): boolean;
  setPlanMinimized(input: { threadId: string; planId: string; campaignVersion: string; minimized: boolean }): void;
  currentNextStep(threadId: string, planId: string, campaignVersion: string): string | null;
  saveNextStep(input: { threadId: string; planId: string; campaignVersion: string; stepId: string | null }): void;
  currentDismissedNextStep(threadId: string, planId: string, campaignVersion: string): string | null;
  saveDismissedNextStep(input: { threadId: string; planId: string; campaignVersion: string; stepId: string | null }): void;
  currentDirection(threadId: string): CampaignPlanDirection | null;
  saveDirection(input: { threadId: string; planId: string; campaignVersion: string; angle: string; hook: string | null }): void;
  clearDirection(threadId: string): void;
};

export type CampaignPlanIssue = "required" | "too-many" | "empty" | "too-long" | "duplicate";

type NewStepId = () => string;

function cleanPlanText(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim();
}

function actionForDeliverable(deliverable: string, locale: CampaignPlanLocale): string {
  const value = deliverable.trim();
  if (locale === "zh") {
    const knownEnglish = value.toLowerCase();
    if (/^(captions?|post copy)$/.test(knownEnglish)) return "撰寫文案";
    if (/^(shot list|filming checklist)$/.test(knownEnglish)) return "建立拍攝清單";
    if (/^carousel$/.test(knownEnglish)) return "規劃輪播內容";
    if (/^invitations?$/.test(knownEnglish)) return "撰寫邀請訊息";
    if (/^(reel script|video script|short-video script)$/.test(knownEnglish)) return "撰寫短片腳本";
    if (/^(reels?|short[- ]?video|video)$/.test(knownEnglish)) return "規劃短片內容";
    if (/文案/.test(value)) return "撰寫文案";
    if (/拍攝清單/.test(value)) return "建立拍攝清單";
    if (/輪播/.test(value)) return "規劃輪播內容";
    if (/邀請/.test(value)) return "撰寫邀請訊息";
    if (/腳本/.test(value)) return `撰寫${value}`;
    if (/短片|影片|視頻|视频/.test(value)) return `規劃${value}`;
    return `準備「${value}」`;
  }
  const lower = value.toLowerCase();
  if (/captions?|post copy/.test(lower)) return "Draft the caption";
  if (/shot list|filming checklist/.test(lower)) return "Create the shot list";
  if (/carousel/.test(lower)) return "Plan the carousel";
  if (/invitations?/.test(lower)) return "Draft the invitation";
  if (/script/.test(lower)) return `Draft the ${value}`;
  if (/reels?|short[- ]?video|video/.test(lower)) return `Plan the ${value}`;
  return `Prepare ${value}`;
}

function reviewStep(campaign: CampaignContext, locale: CampaignPlanLocale): string | null {
  const facts = campaign.keyFacts.length > 0;
  const deadline = Boolean(campaign.deadline);
  if (locale === "zh") {
    if (facts && deadline) return "分享前核對重要資料與截止日期";
    if (facts) return "分享前核對重要資料";
    if (deadline) return "分享前核對截止日期";
    return null;
  }
  if (facts && deadline) return "Check the key facts and deadline before sharing";
  if (facts) return "Check the key facts before sharing";
  if (deadline) return "Check the deadline before sharing";
  return null;
}

/**
 * Deterministic preview starter. It turns confirmed campaign fields into
 * suggested actions without adding facts, promises or unlisted deliverables.
 */
export function proposeCampaignPlan(
  campaign: CampaignContext,
  locale: CampaignPlanLocale,
  newStepId: NewStepId = () => crypto.randomUUID(),
): CampaignPlanDraft {
  const titles: string[] = [];
  const deliverables = campaign.deliverables.slice(0, 6);
  if (deliverables.length) {
    for (const deliverable of deliverables) titles.push(actionForDeliverable(deliverable, locale));
    if (campaign.channels.length > 1) {
      const extra = campaign.channels.slice(1);
      const extraText = extra.join("、");
      titles.push(locale === "zh"
        ? `調整交付內容以配合${/^[A-Za-z0-9]/.test(extraText) ? " " : ""}${extraText}`
        : `Adapt the deliverables for ${extra.join(", ")}`);
    }
  } else {
    titles.push(locale === "zh" ? "定下主要訊息" : "Agree the main message");
    if (campaign.channels.length) {
      campaign.channels.forEach((channel, index) => {
        titles.push(index === 0
          ? (locale === "zh" ? `規劃 ${channel} 內容` : `Outline the ${channel} content`)
          : (locale === "zh" ? `調整訊息以配合 ${channel}` : `Adapt the message for ${channel}`));
      });
    } else {
      titles.push(locale === "zh" ? "構思主要貼文內容" : "Outline the main post");
    }
  }
  const review = reviewStep(campaign, locale);
  if (review) titles.push(review);
  return {
    steps: titles.slice(0, CAMPAIGN_PLAN_LIMITS.steps).map(text => ({ id: newStepId(), text, done: false })),
  };
}

export function campaignPlanIssue(draft: CampaignPlanDraft): CampaignPlanIssue | null {
  if (draft.steps.length === 0) return "required";
  if (draft.steps.length > CAMPAIGN_PLAN_LIMITS.steps) return "too-many";
  const ids = new Set<string>();
  for (const step of draft.steps) {
    const id = step.id.trim();
    if (!id || ids.has(id)) return "duplicate";
    ids.add(id);
    const text = cleanPlanText(step.text);
    if (!text) return "empty";
    if (Array.from(text).length > CAMPAIGN_PLAN_LIMITS.step) return "too-long";
  }
  return null;
}

export function normalizeCampaignPlanDraft(draft: CampaignPlanDraft): CampaignPlanDraft {
  const issue = campaignPlanIssue(draft);
  if (issue) throw new Error(`campaign_plan_${issue}`);
  return {
    steps: draft.steps.map(step => ({ id: step.id.trim(), text: cleanPlanText(step.text), done: Boolean(step.done) })),
  };
}

export function campaignPlanFingerprint(draft: CampaignPlanDraft): string {
  return JSON.stringify(draft.steps.map(({ id, text, done }) => ({ id, text, done })));
}

export function nextCampaignPlanStep(plan: CampaignPlan): CampaignPlanStep | null {
  return plan.steps.find(step => !step.done) ?? null;
}

/** Formats a plan snapshot for the editable shooting-outline brief. */
export function campaignPlanBriefSection(plan: CampaignPlan, locale: CampaignPlanLocale): string {
  const next = nextCampaignPlanStep(plan);
  const lines = plan.steps.map(step => {
    if (step.done) return locale === "zh" ? `✓ 已完成：${step.text}` : `✓ Done: ${step.text}`;
    if (step.id === next?.id) return locale === "zh" ? `→ 下一步：${step.text}` : `→ Next: ${step.text}`;
    return locale === "zh" ? `○ 未完成：${step.text}` : `○ To do: ${step.text}`;
  });
  return [locale === "zh" ? "活動計劃" : "Campaign plan", ...lines].join("\n");
}

/** A custom deliverable can already contain the same quotes as the request. */
export function campaignRequestLabel(message: string): string | null {
  const marker = /(?:Help me with the next campaign step|Campaign step):[ \t]*([“"])|請協助我完成下一個活動步驟：(「)/i.exec(message);
  if (!marker) return null;
  const open = marker[1] ?? marker[2];
  const close = open === "「" ? "」" : open === "“" ? "”" : '"';
  const start = marker.index + marker[0].length;
  let depth = 1;
  for (let i = start; i < message.length; i++) {
    const char = message[i];
    if (char === "\n" || char === "\r") return null;
    if (char === close) {
      if (--depth === 0) return message.slice(start, i).trim() || null;
    } else if (char === open) depth++;
  }
  return null;
}

/** Older messages without a stored link must identify one unambiguous unfinished step. */
export function campaignPlanStepForRequest(message: string, plan: CampaignPlan): CampaignPlanStep | null {
  const label = campaignRequestLabel(message);
  if (!label) return null;
  const requested = cleanPlanText(label).toLocaleLowerCase();
  const matches = plan.steps.filter(step => step.text.toLocaleLowerCase() === requested);
  return matches.length === 1 && !matches[0].done ? matches[0] : null;
}

/** Builds an editable request draft from one confirmed plan step and any confirmed direction. */
export function suggestCampaignNextRequest(
  step: CampaignPlanStep,
  locale: CampaignPlanLocale,
  deadline: string | null,
  angle?: string | null,
  hook?: string | null,
): string {
  const text = cleanPlanText(step.text);
  const angleText = angle ? cleanPlanText(angle) : "";
  const hookText = hook && campaignHookIssue(hook) === null ? normalizeCampaignHook(hook) : "";
  const angleLine = angleText
    ? (locale === "zh" ? `\n\n活動角度：${angleText}` : `\n\nCampaign angle: ${angleText}`)
    : "";
  if (hookText) {
    if (locale === "zh") {
      const due = deadline ? `截止日期是 ${deadline}。` : "";
      return `請協助我完成下一個活動步驟：「${text}」。${due}請使用已確認的活動背景，缺少的資料先問我。${angleLine}\n\n開場：${hookText}`;
    }
    // Keep every confirmed choice in the same 500-character request, even at its longest input.
    const due = deadline ? ` Due ${deadline}.` : "";
    const direction = angleText ? `Angle: ${angleText}\n` : "";
    return `Campaign step: “${text}”.${due}\n${direction}Opening: ${hookText}\nUse confirmed context; ask if anything is missing.`;
  }
  if (locale === "zh") {
    const due = deadline ? `截止日期是 ${deadline}。` : "";
    return `請協助我完成下一個活動步驟：「${text}」。${due}請使用已確認的活動背景，缺少的資料先問我。${angleLine}`;
  }
  const due = deadline ? ` The deadline is ${deadline}.` : "";
  return `Help me with the next campaign step: “${text}”.${due} Use the confirmed campaign context and ask for any missing details first.${angleLine}`;
}
