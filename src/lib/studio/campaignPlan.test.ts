import { describe, expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import {
  CAMPAIGN_PLAN_LIMITS,
  campaignPlanFingerprint,
  campaignPlanIssue,
  normalizeCampaignPlanDraft,
  proposeCampaignPlan,
  type CampaignPlanLocale,
} from "./campaignPlan";

function campaign(overrides: Partial<{
  title: string;
  channels: string[];
  deliverables: string[];
  keyFacts: string[];
  deadline: string | null;
}> = {}) {
  return createCampaignContext({
    scope: "creator-studio",
    id: "campaign-weekend",
    revision: 1,
    updatedAt: "2026-12-18T00:00:00Z",
    title: "Weekend brunch",
    objective: "Bring nearby students in this weekend",
    audience: "Nearby university students",
    channels: ["Instagram", "Reels"],
    deliverables: ["Caption", "Shot list"],
    keyFacts: ["Opens at 10:00"],
    deadline: "2026-12-20",
    ...overrides,
  });
}

function texts(locale: CampaignPlanLocale, context: ReturnType<typeof campaign>) {
  return proposeCampaignPlan(context, locale).steps.map(step => step.text);
}

describe("campaign plan proposals", () => {
  it("turns confirmed English deliverables into ordered, unfinished steps", () => {
    let count = 0;
    const draft = proposeCampaignPlan(campaign(), "en", () => `step-${++count}`);
    expect(draft.steps).toEqual([
      { id: "step-1", text: "Draft the caption", done: false },
      { id: "step-2", text: "Create the shot list", done: false },
      { id: "step-3", text: "Adapt the deliverables for Reels", done: false },
      { id: "step-4", text: "Check the key facts and deadline before sharing", done: false },
    ]);
    expect(new Set(draft.steps.map(step => step.id)).size).toBe(4);
  });

  it("uses Traditional Chinese actions and leaves campaign facts out of suggested steps", () => {
    const context = campaign({
      deliverables: ["文案", "短片腳本", "拍攝清單"],
      channels: ["Instagram", "小紅書"],
      keyFacts: ["十點開門"],
    });
    expect(texts("zh", context)).toEqual([
      "撰寫文案",
      "撰寫短片腳本",
      "建立拍攝清單",
      "調整交付內容以配合小紅書",
      "分享前核對重要資料與截止日期",
    ]);
    expect(texts("zh", context).join(" ")).not.toContain("十點開門");
  });

  it("keeps custom deliverables verbatim and does not invent missing details", () => {
    expect(texts("zh", campaign({
      deliverables: ["Caption", "Shot list", "Brand poster"],
      channels: ["Instagram"],
      keyFacts: [],
      deadline: null,
    }))).toEqual(["撰寫文案", "建立拍攝清單", "準備「Brand poster」"]);
    expect(texts("en", campaign({
      deliverables: ["30-second teaser", "Harbour tea invitation"],
      channels: ["Instagram"],
      keyFacts: [],
      deadline: null,
    }))).toEqual(["Prepare 30-second teaser", "Draft the invitation"]);
    expect(texts("zh", campaign({
      deliverables: ["品牌故事海報"],
      channels: ["Instagram"],
      keyFacts: [],
      deadline: null,
    }))).toEqual(["準備「品牌故事海報」"]);
  });

  it("proposes a grounded starter from channels when deliverables are empty", () => {
    expect(texts("en", campaign({ deliverables: [], channels: ["Instagram", "Reels"], keyFacts: [], deadline: null })))
      .toEqual(["Agree the main message", "Outline the Instagram content", "Adapt the message for Reels"]);
    expect(texts("zh", campaign({ deliverables: [], channels: ["Instagram", "Reels"], keyFacts: [], deadline: null })))
      .toEqual(["定下主要訊息", "規劃 Instagram 內容", "調整訊息以配合 Reels"]);
    expect(texts("en", campaign({ deliverables: [], channels: [], keyFacts: ["Opens at 10:00"], deadline: null })))
      .toEqual(["Agree the main message", "Outline the main post", "Check the key facts before sharing"]);
    expect(texts("en", campaign({ deliverables: [], channels: [], keyFacts: [], deadline: "2026-12-20" })))
      .toEqual(["Agree the main message", "Outline the main post", "Check the deadline before sharing"]);
  });

  it("caps the starter at eight steps for a full campaign", () => {
    const draft = proposeCampaignPlan(campaign({
      deliverables: ["Caption", "Reel script", "Shot list", "Carousel", "Invitation", "Launch checklist"],
      channels: ["Instagram", "Reels", "TikTok", "YouTube"],
    }), "en");
    expect(draft.steps).toHaveLength(CAMPAIGN_PLAN_LIMITS.steps);
    expect(draft.steps.at(-1)?.text).toBe("Check the key facts and deadline before sharing");
  });
});

describe("campaign plan drafts", () => {
  const valid = (text: string, id = "one") => ({ steps: [{ id, text, done: false }] });

  it("rejects empty plans, empty steps, duplicates and overlong content", () => {
    expect(campaignPlanIssue({ steps: [] })).toBe("required");
    expect(campaignPlanIssue(valid("   "))).toBe("empty");
    expect(campaignPlanIssue({ steps: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, text: "Step", done: false })) })).toBe("too-many");
    expect(campaignPlanIssue(valid("x".repeat(141)))).toBe("too-long");
    expect(campaignPlanIssue({ steps: [{ id: "same", text: "One", done: false }, { id: "same", text: "Two", done: false }] })).toBe("duplicate");
    expect(campaignPlanIssue(valid("x".repeat(140)))).toBeNull();
  });

  it("normalizes whitespace while preserving ids, order and completion", () => {
    const draft = { steps: [
      { id: "a", text: "  Draft\t the \n caption  ", done: true },
      { id: "b", text: " Create the shot list ", done: false },
    ] };
    expect(normalizeCampaignPlanDraft(draft)).toEqual({ steps: [
      { id: "a", text: "Draft the caption", done: true },
      { id: "b", text: "Create the shot list", done: false },
    ] });
    expect(campaignPlanFingerprint(draft)).toBe(JSON.stringify(draft.steps));
    expect(() => normalizeCampaignPlanDraft({ steps: [] })).toThrow("campaign_plan_required");
  });
});
