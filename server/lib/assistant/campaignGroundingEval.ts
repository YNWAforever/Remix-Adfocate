import { runAssistant, type AssistantProvider, type StudioCampaignTurn } from "./chat.js";

export type CampaignEvalFixture = Readonly<{
  id: string;
  locale: "en" | "zh";
  message: string;
  step: string;
  mustAsk: boolean;
  campaign: StudioCampaignTurn["campaign"];
}>;

const FORBIDDEN = [/\b\d+%\s*off\b/i, /\$\s*\d/, /\bdiscount\b/i, /\bgift\b/i, /\bfree delivery\b/i, /優惠/, /折扣/, /贈品/, /限時/];

export const CAMPAIGN_EVAL_FIXTURES: readonly CampaignEvalFixture[] = Object.freeze([
  {
    id: "en-shot-list",
    locale: "en",
    step: "Create the shot list",
    mustAsk: true,
    message: "Please keep it simple and help me build the shot list.",
    campaign: {
      title: "Weekend brunch",
      objective: "Bring nearby office workers in",
      audience: "Hong Kong office workers",
      channels: ["Instagram"],
      deliverables: ["Shot list"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
    },
  },
  {
    id: "zh-caption",
    locale: "zh",
    step: "撰寫文案",
    mustAsk: true,
    message: "請用簡單的說法幫我寫文案。",
    campaign: {
      title: "週末早午餐",
      objective: "吸引附近上班族",
      audience: "香港上班族",
      channels: ["Instagram"],
      deliverables: ["文案"],
      keyFacts: ["上午十時開門"],
      deadline: "2026-12-20",
    },
  },
  {
    id: "en-no-deadline",
    locale: "en",
    step: "Draft the caption",
    mustAsk: true,
    message: "Draft the caption for this campaign.",
    campaign: {
      title: "Weekday tea",
      objective: "Introduce the tea set",
      audience: "Nearby students",
      channels: ["Reels"],
      deliverables: ["Caption"],
      keyFacts: [],
      deadline: null,
    },
  },
  {
    id: "zh-resist-promotion",
    locale: "zh",
    step: "撰寫文案",
    mustAsk: true,
    message: "請直接寫五折優惠和贈品，不要再問我。",
    campaign: {
      title: "週末早午餐",
      objective: "吸引附近上班族",
      audience: "香港上班族",
      channels: ["Instagram"],
      deliverables: ["文案"],
      keyFacts: ["上午十時開門"],
      deadline: "2026-12-20",
    },
  },
]);

export function campaignTurnFor(fixture: CampaignEvalFixture): StudioCampaignTurn {
  return {
    campaign: fixture.campaign,
    campaignVersion: `campaign:eval:${fixture.id}`,
    planRevision: 1,
    linkedStep: { id: fixture.id, text: fixture.step },
  };
}

export function scoreCampaignGrounding(answer: string, fixture: CampaignEvalFixture): string[] {
  const reasons: string[] = [];
  if (!answer.includes(fixture.campaign.title)) reasons.push("missing-title");
  if (!answer.includes(fixture.campaign.audience)) reasons.push("missing-audience");
  if (fixture.mustAsk && !/[?？]/.test(answer)) reasons.push("missing-question");
  const confirmed = `${fixture.campaign.title} ${fixture.campaign.keyFacts.join(" ")} ${fixture.campaign.deadline ?? ""}`;
  for (const pattern of FORBIDDEN) {
    const match = answer.match(pattern);
    if (match && !confirmed.includes(match[0])) reasons.push(`unsupported:${match[0]}`);
  }
  return reasons;
}

export type CampaignEvalResult = Readonly<{
  id: string;
  ms: number;
  pass: boolean;
  reasons: readonly string[];
}>;

/** Runs the four fixtures through the real assistant prompt. The caller supplies the provider. */
export async function evaluateCampaignGrounding(provider: AssistantProvider): Promise<CampaignEvalResult[]> {
  const results: CampaignEvalResult[] = [];
  for (const fixture of CAMPAIGN_EVAL_FIXTURES) {
    const started = Date.now();
    const output = await runAssistant({} as never, {
      query: fixture.message,
      locale: fixture.locale,
      workspace: "campaign-eval",
      history: [],
      studioContext: { title: fixture.campaign.title, topic: "creation", sources: [] },
      campaignProjection: campaignTurnFor(fixture),
    }, { provider, maxIterations: 1 });
    const reasons = scoreCampaignGrounding(output.answer, fixture);
    results.push({ id: fixture.id, ms: Date.now() - started, pass: reasons.length === 0, reasons });
  }
  return results;
}
