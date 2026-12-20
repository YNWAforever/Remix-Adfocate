import { describe, expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { CAMPAIGN_HOOK_LIMITS } from "./campaignHooks";
import { creativeTasks } from "./creativeTasks";
import {
  CAMPAIGN_NEXT_REQUEST_LIMITS,
  CAMPAIGN_PLAN_LIMITS,
  campaignPlanBriefSection,
  campaignPlanFingerprint,
  campaignPlanStepForRequest,
  campaignPlanIssue,
  nextCampaignPlanStep,
  normalizeCampaignPlanDraft,
  proposeCampaignPlan,
  suggestCampaignNextRequest,
  type CampaignPlan,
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

describe("campaign next-step requests", () => {
  const plan: CampaignPlan = {
    id: "plan-weekend", threadId: "thread-a", brandId: null, campaignId: "campaign-weekend",
    campaignVersion: "campaign:creator-studio:1111111111111111", campaignTitle: "Weekend brunch", revision: 2,
    updatedAt: "2026-12-18T01:00:00Z", steps: [
      { id: "caption", text: "Draft the caption", done: true },
      { id: "shot-list", text: "Create the shot list", done: false },
      { id: "review", text: "Check the key facts before sharing", done: false },
    ],
  };

  it("selects only the first unfinished step and stops when all steps are done", () => {
    expect(nextCampaignPlanStep(plan)).toEqual({ id: "shot-list", text: "Create the shot list", done: false });
    expect(nextCampaignPlanStep({ ...plan, steps: plan.steps.map(step => ({ ...step, done: true })) })).toBeNull();
  });

  it("builds editable English and Traditional Chinese requests from the step and deadline", () => {
    const step = plan.steps[1];
    expect(suggestCampaignNextRequest(step, "en", "2026-12-20")).toBe(
      "Help me with the next campaign step: “Create the shot list”. The deadline is 2026-12-20. "
      + "Use the confirmed campaign context and ask for any missing details first.",
    );
    expect(suggestCampaignNextRequest(step, "en", null)).toBe(
      "Help me with the next campaign step: “Create the shot list”. "
      + "Use the confirmed campaign context and ask for any missing details first.",
    );
    expect(suggestCampaignNextRequest({ ...step, text: "建立拍攝清單" }, "zh", "2026-12-20")).toBe(
      "請協助我完成下一個活動步驟：「建立拍攝清單」。截止日期是 2026-12-20。"
      + "請使用已確認的活動背景，缺少的資料先問我。",
    );
    expect(suggestCampaignNextRequest({ ...step, text: "建立拍攝清單" }, "zh", null)).toBe(
      "請協助我完成下一個活動步驟：「建立拍攝清單」。請使用已確認的活動背景，缺少的資料先問我。",
    );
    expect(suggestCampaignNextRequest({ ...step, text: "x".repeat(140) }, "en", "2026-12-20").length)
      .toBeLessThanOrEqual(CAMPAIGN_NEXT_REQUEST_LIMITS.request);
  });

  it("fits the longest step and confirmed angle into a request with the deadline intact", () => {
    const step = { id: "caption", text: "文".repeat(140), done: false };
    const angle = "🍵".repeat(180);
    for (const locale of ["en", "zh"] as const) {
      const generated = suggestCampaignNextRequest(step, locale, "2026-12-20", angle);
      expect(generated).toContain(step.text);
      expect(generated).toContain(angle);
      expect(generated).toContain("2026-12-20");
      expect(Array.from(generated).length).toBeLessThanOrEqual(CAMPAIGN_NEXT_REQUEST_LIMITS.request);
    }
  });

  it("keeps the longest step, angle and chosen opening hook together within the request limit", () => {
    const step = { id: "caption", text: "文".repeat(140), done: false };
    const angle = "🍵".repeat(180);
    const hook = "句".repeat(CAMPAIGN_HOOK_LIMITS.text);
    const english = suggestCampaignNextRequest(step, "en", "2026-12-20", angle, hook);
    const chinese = suggestCampaignNextRequest(step, "zh", "2026-12-20", angle, hook);
    for (const generated of [english, chinese]) {
      expect(generated).toContain(step.text);
      expect(generated).toContain(angle);
      expect(generated).toContain(hook);
      expect(generated).toContain("2026-12-20");
      expect(Array.from(generated).length).toBeLessThanOrEqual(CAMPAIGN_NEXT_REQUEST_LIMITS.request);
    }
    expect(english).toMatch(/^Campaign step:/);
    expect(chinese).toContain(`活動角度：${angle}`);
    expect(chinese).toContain(`開場：${hook}`);
  });

  it.each([
    ["Caption", "文案", "Draft the caption", "撰寫文案"],
    ["Carousel", "輪播", "Plan the carousel", "規劃輪播內容"],
    ["Reel script", "短片腳本", "Draft the Reel script", "撰寫短片腳本"],
  ])("develops the chosen hook into a %s request in both languages", (enDeliverable, zhDeliverable, enAction, zhAction) => {
    const angle = "Begin with the first cup";
    const hook = "One detail worth knowing: Opens at 10:00.";
    for (const [locale, deliverable, action] of [["en", enDeliverable, enAction], ["zh", zhDeliverable, zhAction]] as const) {
      const proposal = proposeCampaignPlan(campaign({ deliverables: [deliverable] }), locale, () => "first");
      const generated = suggestCampaignNextRequest(proposal.steps[0], locale, null, angle, hook);
      expect(proposal.steps[0].text).toBe(action);
      expect(generated).toContain(hook);
      expect(generated).toContain(angle);
      expect(generated).toContain(action);
      expect(generated).not.toMatch(/discount|free|guarantee|折扣|免費|保證/i);
      expect(creativeTasks(generated)).not.toContain("hooks");
    }
  });

  it("keeps the creator's step wording and introduces no promotion or claim", () => {
    const custom = { id: "custom", text: "Harbour tea, no discount", done: false };
    const request = suggestCampaignNextRequest(custom, "en", null);
    expect(request).toContain("“Harbour tea, no discount”");
    expect(request).not.toMatch(/\d+%|promotion|guarantee/i);
  });
});

describe("linking plan-step requests to replies", () => {
  const plan: CampaignPlan = {
    id: "plan-weekend", threadId: "thread-a", brandId: null, campaignId: "campaign-weekend",
    campaignVersion: "campaign:creator-studio:1111111111111111", campaignTitle: "Weekend brunch", revision: 2,
    updatedAt: "2026-12-18T01:00:00Z", steps: [
      { id: "caption", text: "Draft the caption", done: true },
      { id: "shot-list", text: "Create the shot list", done: false },
      { id: "review", text: "Check the key facts before sharing", done: false },
    ],
  };

  it("matches only an explicit generated request to its unfinished step", () => {
    const step = plan.steps[1];
    expect(campaignPlanStepForRequest(suggestCampaignNextRequest(step, "en", "2026-12-20"), plan)).toEqual(step);
    expect(campaignPlanStepForRequest(suggestCampaignNextRequest(step, "en", null) + " Please keep it brief.", plan)).toEqual(step);
    expect(campaignPlanStepForRequest("Create the shot list for the weekend campaign.", plan)).toBeNull();
    expect(campaignPlanStepForRequest(suggestCampaignNextRequest(step, "en", null), {
      ...plan, steps: plan.steps.map(item => item.id === "shot-list" ? { ...item, done: true } : item),
    })).toBeNull();
  });

  it.each([
    ["zh", "準備「Window card」"],
    ["zh", "準備「店內「週末」海報」"],
    ["en", "Prepare “Window card” for the door"],
    ["en", 'Prepare "Weekend" card'],
  ] as const)("matches the entire quoted %s step when a thread is reopened: %s", (locale, text) => {
    const step = { id: "card", text, done: false };
    const message = suggestCampaignNextRequest(step, locale, null, "At the window", "The first cup.");
    expect(campaignPlanStepForRequest(message + " Then ask about “timing”.", { ...plan, steps: [step] })).toEqual(step);
  });

  it("does not guess a step from an incomplete or ambiguous marker", () => {
    const step = { id: "card", text: "準備「Window card", done: false };
    expect(campaignPlanStepForRequest("請協助我完成下一個活動步驟：「準備「Window card」。", { ...plan, steps: [step] })).toBeNull();
    const repeated = { ...plan.steps[1], id: "another-shot-list" };
    expect(campaignPlanStepForRequest(suggestCampaignNextRequest(repeated, "en", null), {
      ...plan, steps: [plan.steps[1], repeated],
    })).toBeNull();
  });

  it("matches Traditional Chinese requests and ignores edited step wording", () => {
    const chinesePlan = { ...plan, steps: [
      { id: "caption", text: "撰寫文案", done: true },
      { id: "shot-list", text: "建立拍攝清單", done: false },
    ] };
    const step = chinesePlan.steps[1];
    expect(campaignPlanStepForRequest(suggestCampaignNextRequest(step, "zh", "2026-12-20"), chinesePlan)).toEqual(step);
    expect(campaignPlanStepForRequest("請協助我完成下一個活動步驟：「建立拍攝清單」並直接發布。", chinesePlan)).toEqual(step);
    expect(campaignPlanStepForRequest("請協助我完成下一個活動步驟：「整理拍攝清單」。", chinesePlan)).toBeNull();
    expect(campaignPlanStepForRequest('Help me with the next campaign step: "Create the shot list".', plan)).toEqual(plan.steps[1]);
    expect(campaignPlanStepForRequest("建立拍攝清單", chinesePlan)).toBeNull();
  });
});

describe("campaign plan brief sections", () => {
  const plan: CampaignPlan = {
    id: "plan-weekend", threadId: "thread-a", brandId: null, campaignId: "campaign-weekend",
    campaignVersion: "campaign:creator-studio:1111111111111111", campaignTitle: "Weekend brunch", revision: 2,
    updatedAt: "2026-12-18T01:00:00Z", steps: [
      { id: "caption", text: "Draft the caption", done: true },
      { id: "shot-list", text: "Create the shot list", done: false },
      { id: "review", text: "Check the key facts before sharing", done: false },
    ],
  };

  it("formats completed, next and remaining steps in English", () => {
    expect(campaignPlanBriefSection(plan, "en")).toBe(
      "Campaign plan\n✓ Done: Draft the caption\n→ Next: Create the shot list\n○ To do: Check the key facts before sharing",
    );
  });

  it("formats Traditional Chinese progress and marks every step done at completion", () => {
    const chinese = { ...plan, steps: [
      { id: "caption", text: "撰寫文案", done: true },
      { id: "shot-list", text: "建立拍攝清單", done: false },
      { id: "review", text: "分享前核對重要資料", done: false },
    ] };
    expect(campaignPlanBriefSection(chinese, "zh")).toBe(
      "活動計劃\n✓ 已完成：撰寫文案\n→ 下一步：建立拍攝清單\n○ 未完成：分享前核對重要資料",
    );
    const complete = { ...plan, steps: plan.steps.map(step => ({ ...step, done: true })) };
    expect(campaignPlanBriefSection(complete, "en")).not.toContain("→");
    expect(campaignPlanBriefSection(complete, "en").match(/✓ Done/g)).toHaveLength(3);
  });

  it("keeps the creator's wording and introduces no claims or promotions", () => {
    const custom = { ...plan, steps: [{ id: "custom", text: "Harbour tea, no discount", done: false }] };
    const section = campaignPlanBriefSection(custom, "en");
    expect(section).toContain("→ Next: Harbour tea, no discount");
    expect(section).not.toMatch(/\d+%|promotion|guarantee/i);
  });
});
