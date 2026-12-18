import { describe, expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import {
  CAMPAIGN_ANGLE_LIMITS,
  campaignAngleIssue,
  normalizeCampaignAngle,
  proposeCampaignAngles,
} from "./campaignAngle";

function context(overrides: Partial<Parameters<typeof createCampaignContext>[0]> = {}) {
  return createCampaignContext({
    scope: "creator-studio",
    id: "campaign-angle",
    revision: 1,
    updatedAt: "2026-12-18T00:00:00Z",
    title: "週末早午餐",
    objective: "吸引附近學生週末到店",
    audience: "附近大學生",
    channels: ["Instagram", "Reels"],
    deliverables: ["文案", "拍攝清單"],
    keyFacts: ["十點開門"],
    deadline: "2026-12-20",
    ...overrides,
  });
}

describe("campaign angle suggestions", () => {
  it("builds three deterministic angles from confirmed campaign fields only", () => {
    const campaign = context();
    const zh = proposeCampaignAngles(campaign, "zh");
    const en = proposeCampaignAngles(campaign, "en");
    expect(zh.map(angle => angle.id)).toEqual(["audience", "goal", "fact"]);
    expect(en.map(angle => angle.id)).toEqual(["audience", "goal", "fact"]);
    expect(zh[0].text).toContain("附近大學生");
    expect(zh[1].text).toContain("吸引附近學生週末到店");
    expect(zh[2].text).toContain("十點開門");
    expect(en[0].text).toContain("附近大學生");
    expect(en[1].text).toContain("吸引附近學生週末到店");
    expect(en[2].text).toContain("十點開門");
    expect(proposeCampaignAngles(context(), "zh")).toEqual(zh);
    for (const angle of [...zh, ...en]) {
      expect(angle.text).not.toMatch(/discount|優惠|折扣|\d+%|\$|free/i);
      expect(campaignAngleIssue(angle.text)).toBeNull();
    }
  });

  it("falls back to confirmed format fields or a plain clarity angle without inventing facts", () => {
    const formatted = context({ keyFacts: [] });
    expect(proposeCampaignAngles(formatted, "zh")[2].text).toContain("Instagram");
    expect(proposeCampaignAngles(formatted, "en")[2].text).toContain("Instagram");
    const bare = context({ keyFacts: [], channels: [], deliverables: [] });
    expect(proposeCampaignAngles(bare, "zh")[2].id).toBe("clarity");
    expect(proposeCampaignAngles(bare, "en")[2].text).toContain("附近大學生");
    const long = context({
      objective: "目".repeat(240),
      audience: "學".repeat(160),
      keyFacts: ["事".repeat(180)],
    });
    expect(proposeCampaignAngles(long, "zh").every(angle => campaignAngleIssue(angle.text) === null)).toBe(true);
  });

  it("skips a long fact instead of quoting only part of a condition", () => {
    const long = context({ keyFacts: ["A limited offer applies " + "x".repeat(110) + " after approval only"] });
    for (const locale of ["zh", "en"] as const) {
      const options = proposeCampaignAngles(long, locale);
      expect(options[2].id).toBe("format");
      expect(options.every(option => !option.text.includes("limited offer"))).toBe(true);
    }
  });

  it("normalizes angle text and reports empty or oversized input", () => {
    expect(normalizeCampaignAngle("  用鏡頭\t展示十點開門  ")).toBe("用鏡頭 展示十點開門");
    expect(campaignAngleIssue("   ")).toBe("empty");
    expect(campaignAngleIssue("角".repeat(CAMPAIGN_ANGLE_LIMITS.text))).toBeNull();
    expect(campaignAngleIssue("角".repeat(CAMPAIGN_ANGLE_LIMITS.text + 1))).toBe("too-long");
  });
});
