import { expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { buildCampaignBriefTemplates } from "./campaignBrief";

const campaign = createCampaignContext({
  scope: "creator-studio",
  id: "summer-menu",
  revision: 1,
  updatedAt: "2026-12-17T00:00:00Z",
  title: "Summer menu",
  objective: "Introduce the new menu",
  audience: "Local students",
  channels: [],
  deliverables: ["Caption", "短片腳本", "Carousel", "邀請訊息", "Window card"],
  keyFacts: ["Available on Saturdays"],
  deadline: null,
});

it("preserves deliverable order, custom titles and separate facts", () => {
  const brief = buildCampaignBriefTemplates(campaign, (_zh, en) => en);
  expect(brief.deliverables.map(text => text.split("\n")[0])).toEqual(campaign.deliverables);
  expect(brief.deliverables[0]).toContain("Local students");
  expect(brief.deliverables[1]).toContain("Opening: Show one real detail from Summer menu.");
  expect(brief.deliverables[2]).toContain("One point per card");
  expect(brief.deliverables[3]).toContain("leave unknown dates for confirmation");
  expect(brief.deliverables[4]).toContain("Goal: Introduce the new menu");
  expect(brief.keyFacts).toBe("Key facts\n• Available on Saturdays");
  expect(brief.direction).not.toContain("Deadline");
  expect(brief.includesShotList).toBe(false);
});

it("recognizes a Traditional Chinese shot list and includes the confirmed deadline", () => {
  const brief = buildCampaignBriefTemplates({
    ...campaign,
    deliverables: ["拍攝清單"],
    keyFacts: [],
    deadline: "2026-12-20",
  }, zh => zh);
  expect(brief.deliverables[0]).toContain("拍攝清單\n1.");
  expect(brief.direction).toContain("截止日期：2026-12-20");
  expect(brief.keyFacts).toBe("");
  expect(brief.includesShotList).toBe(true);
});
