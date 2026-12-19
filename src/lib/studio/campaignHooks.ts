import type { CampaignContext } from "@/lib/planning/campaignContext";
import {
  normalizeCampaignAngle,
  proposeCampaignAngles,
  type CampaignAngleLocale,
} from "./campaignAngle.js";

export const CAMPAIGN_HOOK_LIMITS = Object.freeze({
  text: 72,
});

export type CampaignHook = Readonly<{
  id: "question" | "invite" | "detail";
  text: string;
}>;

export type CampaignHookIssue = "empty" | "too-long";

export function normalizeCampaignHook(value: string): string {
  return normalizeCampaignAngle(value);
}

export function campaignHookIssue(value: string): CampaignHookIssue | null {
  const clean = normalizeCampaignHook(value);
  if (!clean) return "empty";
  if (Array.from(clean).length > CAMPAIGN_HOOK_LIMITS.text) return "too-long";
  return null;
}

function withEnding(value: string, ending: string): string {
  return /[.!?。！？…]$/.test(value) ? value : `${value}${ending}`;
}

function fit(template: (value: string) => string, value: string, max: number, allowClip = true): string | null {
  const empty = normalizeCampaignHook(template(""));
  const room = max - Array.from(empty).length;
  if (room < 1) return null;
  const raw = normalizeCampaignHook(value);
  const chars = Array.from(raw);
  if (chars.length > room && !allowClip) return null;
  const fitted = chars.length <= room ? chars.join("") : `${chars.slice(0, Math.max(1, room - 1)).join("").trimEnd()}…`;
  const text = normalizeCampaignHook(template(fitted));
  return text && Array.from(text).length <= max ? text : null;
}

/**
 * Builds three short, editable opening lines from confirmed campaign fields.
 * A fact is used whole or omitted. The suggestions add no offer, price or result.
 */
export function proposeCampaignHooks(
  campaign: CampaignContext,
  locale: CampaignAngleLocale,
  angle?: string | null,
): CampaignHook[] {
  const limit = CAMPAIGN_HOOK_LIMITS.text;
  const zh = locale === "zh";
  const question = fit(title => zh ? `關於${title}，你想先了解甚麼？` : `What would you like to know about ${title}?`, campaign.title, limit);
  const invite = fit(title => zh ? `計劃下一次${title}？先把這個想法存起來。` : `Planning your next ${title}? Save this idea for later.`, campaign.title, limit);
  const fact = zh ? "先從這個細節說起：" : "Start with this detail: ";
  const ending = zh ? "。" : ".";
  const factTemplate = (value: string) => `${fact}${withEnding(value, ending)}`;
  const factHook = campaign.keyFacts[0]
    ? fit(factTemplate, campaign.keyFacts[0], limit, false)
    : null;
  const detail = factHook
    ?? fit(title => zh ? `先從一個細節開始，慢慢認識${title}。` : `Let’s take a closer look at ${title}.`, campaign.title, limit);
  const options: CampaignHook[] = [
    { id: "question", text: question ?? (zh ? "想先問問大家：你最在意的是甚麼？" : "What would you like to know first?") },
    { id: "invite", text: invite ?? (zh ? "想了解更多？先把這個想法存起來。" : "Curious to learn more? Save this idea for later.") },
    { id: "detail", text: detail ?? (zh ? "先從一個細節開始。" : "Let’s start with one detail.") },
  ];
  const angleId = proposeCampaignAngles(campaign, locale)
    .find(option => normalizeCampaignHook(option.text) === normalizeCampaignHook(angle ?? ""))?.id;
  const first = angleId === "goal" ? "invite" : angleId === "fact" || angleId === "format" ? "detail" : "question";
  return [...options.filter(option => option.id === first), ...options.filter(option => option.id !== first)];
}
