import type { CampaignContext } from "@/lib/planning/campaignContext";

export const CAMPAIGN_ANGLE_LIMITS = Object.freeze({
  text: 180,
});

export type CampaignAngle = Readonly<{
  id: string;
  text: string;
}>;

export type CampaignAngleIssue = "empty" | "too-long";
export type CampaignAngleLocale = "en" | "zh";

export function normalizeCampaignAngle(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim();
}

function clip(value: string, max: number): string {
  const chars = Array.from(normalizeCampaignAngle(value));
  if (chars.length <= max) return chars.join("");
  return `${chars.slice(0, Math.max(1, max - 1)).join("").trimEnd()}…`;
}

export function campaignAngleIssue(value: string): CampaignAngleIssue | null {
  const clean = normalizeCampaignAngle(value);
  if (!clean) return "empty";
  if (Array.from(clean).length > CAMPAIGN_ANGLE_LIMITS.text) return "too-long";
  return null;
}

/**
 * Builds up to three deterministic angles from confirmed campaign fields only.
 * It never adds a promotion, price, deadline, product claim or metric.
 */
export function proposeCampaignAngles(campaign: CampaignContext, locale: CampaignAngleLocale): CampaignAngle[] {
  const audience = clip(campaign.audience, 72);
  const objective = clip(campaign.objective, 96);
  const fact = campaign.keyFacts[0];
  const format = campaign.channels[0] || campaign.deliverables[0];
  const zh = locale === "zh";
  // A partial quote could omit a condition or qualifier. Never shorten a fact.
  const lead = fact && fact.length <= 100
    ? { id: "fact", text: zh ? `用「${fact}」開場，再帶出活動主題。` : `Open with “${fact}” and build the story around that detail.` }
    : format
      ? { id: "format", text: zh ? `為「${format}」構思一個讓人停下來看的開場畫面。` : `Start with a striking visual for ${format}, then reveal the campaign idea.` }
      : { id: "clarity", text: zh ? `用一個日常情境，讓${audience}代入其中。` : `Set the scene with an everyday moment familiar to ${audience}.` };
  return [
    { id: "audience", text: zh ? `以${audience}可能會問的問題開場，再用活動資料解答。` : `Open with a question that ${audience} might ask, then answer it with campaign details.` },
    { id: "goal", text: zh ? `圍繞「${objective}」，以一個簡單的行動邀請收尾。` : `Build toward “${objective}” and end with one simple call to action.` },
    lead,
  ];
}
