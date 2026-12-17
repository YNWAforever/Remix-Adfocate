import { describe, expect, it } from "vitest";
import {
  campaignSuggestionDiffers,
  campaignSuggestionFingerprint,
  suggestCampaignContext,
} from "./campaignContextSuggestion";

describe("campaign context suggestions", () => {
  it("copies explicit English campaign details without inventing missing fields", () => {
    expect(suggestCampaignContext(
      "Launch weekend brunch for Hong Kong office workers on Instagram and Reels, "
      + "deadline 2026-12-20. Include a caption and reel script.",
    )).toEqual({
      title: "Weekend brunch",
      objective: "Launch weekend brunch",
      audience: "Hong Kong office workers",
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption", "Reel script"],
      keyFacts: [],
      deadline: "2026-12-20",
    });
  });

  it("copies explicit Traditional Chinese campaign details", () => {
    expect(suggestCampaignContext(
      "幫我推廣週末早午餐，對象是喜歡手沖的香港上班族，平台 Instagram，"
      + "截止 2026年12月20日，需要文案和短片腳本。",
    )).toEqual({
      title: "週末早午餐",
      objective: "推廣週末早午餐",
      audience: "喜歡手沖的香港上班族",
      channels: ["Instagram"],
      deliverables: ["文案", "短片腳本"],
      keyFacts: [],
      deadline: "2026-12-20",
    });
  });

  it("accepts explicit names and month-name deadlines while leaving an unstated goal empty", () => {
    const suggestion = suggestCampaignContext(
      "Campaign: Harbour tea tasting. Audience: nearby university students. Deadline: 20 December 2026.",
    );
    expect(suggestion).toEqual({
      title: "Harbour tea tasting",
      objective: "",
      audience: "nearby university students",
      channels: [],
      deliverables: [],
      keyFacts: [],
      deadline: "2026-12-20",
    });
  });

  it("ignores ordinary creative requests, channel names as audiences, and invalid dates", () => {
    expect(suggestCampaignContext("Write a caption for Instagram.")).toBeNull();
    expect(suggestCampaignContext("幫我寫文案，平台 Instagram。")).toBeNull();
    expect(suggestCampaignContext("")).toBeNull();
    const suggestion = suggestCampaignContext(
      "Launch weekend brunch for Instagram on Instagram, deadline 2026-02-30.",
    );
    expect(suggestion).toMatchObject({ title: "Weekend brunch", audience: "", deadline: null });
  });

  it("compares only suggested fields so an existing campaign keeps unrelated details", () => {
    const current = {
      title: "Old title",
      objective: "Existing objective",
      audience: "Existing audience",
      channels: ["Instagram"],
      deliverables: ["Caption"],
      keyFacts: ["Existing fact"],
      deadline: null,
    };
    const suggestion = suggestCampaignContext(
      "Launch weekend brunch for Hong Kong office workers on Instagram and Reels, deadline 2026-12-20.",
    )!;
    expect(campaignSuggestionDiffers(current, suggestion)).toBe(true);
    expect(campaignSuggestionDiffers({
      ...current,
      title: suggestion.title,
      objective: suggestion.objective,
      audience: suggestion.audience,
      channels: suggestion.channels,
      deadline: suggestion.deadline,
    }, suggestion)).toBe(false);
    expect(campaignSuggestionFingerprint(suggestion)).toBe(JSON.stringify(suggestion));
  });
});
