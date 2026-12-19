import { describe, expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { proposeCampaignAngles } from "./campaignAngle";
import {
  CAMPAIGN_HOOK_LIMITS,
  campaignHookIssue,
  normalizeCampaignHook,
  proposeCampaignHooks,
} from "./campaignHooks";

function context(overrides: Partial<Parameters<typeof createCampaignContext>[0]> = {}) {
  return createCampaignContext({
    scope: "creator-studio", id: "campaign-hooks", revision: 1, updatedAt: "2026-12-18T00:00:00Z",
    title: "Weekend brunch", objective: "Bring nearby students in this weekend", audience: "Nearby university students",
    channels: ["Instagram", "Reels"], deliverables: ["Caption", "Shot list"], keyFacts: ["Opens at 10:00"],
    deadline: "2026-12-20", ...overrides,
  });
}

describe("campaign opening hooks", () => {
  it("offers three deterministic, short opening lines anchored to confirmed campaign fields", () => {
    const campaign = context();
    for (const locale of ["zh", "en"] as const) {
      const hooks = proposeCampaignHooks(campaign, locale);
      expect(hooks.map(hook => hook.id)).toEqual(["question", "invite", "detail"]);
      expect(proposeCampaignHooks(campaign, locale)).toEqual(hooks);
      expect(hooks[0].text).toContain("Weekend brunch");
      expect(hooks[1].text).toContain("Weekend brunch");
      expect(hooks[2].text).toContain("Opens at 10:00");
      for (const hook of hooks) {
        expect(campaignHookIssue(hook.text)).toBeNull();
        expect(hook.text).not.toMatch(/discount|free|guarantee|%|\$|折扣|免費|保證|優惠/i);
      }
    }
    expect(proposeCampaignHooks(campaign, "zh")[0].text).toMatch(/想先了解/);
    expect(proposeCampaignHooks(campaign, "en")[1].text).toMatch(/^Planning your next/);
  });

  it("puts the emphasis of a chosen suggested angle first and keeps a neutral order for custom angles", () => {
    const campaign = context();
    for (const locale of ["zh", "en"] as const) {
      const angles = proposeCampaignAngles(campaign, locale);
      expect(proposeCampaignHooks(campaign, locale, angles[0].text)[0].id).toBe("question");
      expect(proposeCampaignHooks(campaign, locale, angles[1].text)[0].id).toBe("invite");
      expect(proposeCampaignHooks(campaign, locale, angles[2].text)[0].id).toBe("detail");
      expect(proposeCampaignHooks(campaign, locale, "My own direction")[0].id).toBe("question");
      expect(proposeCampaignHooks(campaign, locale, "My own direction")).toHaveLength(3);
    }
  });

  it("never truncates a fact or a title into a misleading fragment", () => {
    const longFact = "Only available at the harbour branch after approval " + "on a weekday ".repeat(8);
    const longTitle = "A very long community campaign title that keeps going " + "with extra detail ".repeat(3);
    const campaign = context({ title: longTitle, keyFacts: [longFact] });
    for (const locale of ["zh", "en"] as const) {
      const hooks = proposeCampaignHooks(campaign, locale);
      expect(hooks).toHaveLength(3);
      expect(hooks.every(hook => campaignHookIssue(hook.text) === null)).toBe(true);
      expect(hooks[2].text).not.toContain("Only available");
      expect(hooks[2].text).not.toContain("after approval");
      expect(hooks.find(hook => hook.id === "question")?.text).toContain("…");
    }
  });

  it("uses a complete concise Chinese fact and normalizes custom hook input", () => {
    const hooks = proposeCampaignHooks(context({ keyFacts: ["十點開門"] }), "zh");
    expect(hooks.find(hook => hook.id === "detail")?.text).toContain("十點開門");
    expect(proposeCampaignHooks(context({ keyFacts: ["十點開門！"] }), "zh").find(hook => hook.id === "detail")?.text)
      .toBe("先從這個細節說起：十點開門！");
    expect(normalizeCampaignHook("  先從\t一個細節開始  ")).toBe("先從 一個細節開始");
    expect(campaignHookIssue("   ")).toBe("empty");
    expect(campaignHookIssue("開".repeat(CAMPAIGN_HOOK_LIMITS.text))).toBeNull();
    expect(campaignHookIssue("開".repeat(CAMPAIGN_HOOK_LIMITS.text + 1))).toBe("too-long");
  });
});
