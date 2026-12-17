import { describe, expect, it } from "vitest";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import {
  campaignDraftFromContext,
  campaignSuggestionDiffers,
  campaignSuggestionFingerprint,
  suggestCampaignContext,
  suggestCampaignContextUpdate,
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

  it("suggests only explicitly corrected campaign fields in English", () => {
    const current = suggestCampaignContext(
      "Launch weekend brunch for Hong Kong office workers on Instagram and Reels, deadline 2026-12-20. Include a caption.",
    )!;
    expect(suggestCampaignContextUpdate(
      "Change the deadline to 2027-01-05 and focus only on Instagram.",
      current,
    )).toEqual({
      ...current,
      channels: ["Instagram"],
      deadline: "2027-01-05",
    });
    expect(suggestCampaignContextUpdate(
      "Rename campaign to Spring menu. Change goal to welcome returning visitors. Drop Reels from channels.",
      current,
    )).toEqual({
      ...current,
      title: "Spring menu",
      objective: "welcome returning visitors",
      channels: ["Instagram"],
    });
    expect(suggestCampaignContextUpdate("Remove the deadline.", current)).toEqual({
      ...current,
      deadline: null,
    });
    expect(suggestCampaignContextUpdate("Write a shorter caption.", current)).toBeNull();
  });

  it("suggests explicit Traditional Chinese corrections without changing unrelated fields", () => {
    const current = suggestCampaignContext(
      "幫我推廣週末早午餐，對象是喜歡手沖的香港上班族，平台 Instagram，截止 2026-12-20，需要文案。",
    )!;
    expect(suggestCampaignContextUpdate(
      "活動名稱改為平日茶餐，目標改為吸引附近學生，受眾改為附近大學生，"
      + "平台改為 Instagram，交付內容改為文案和拍攝清單，截止日期改為 2027-01-05。",
      current,
    )).toEqual({
      title: "平日茶餐",
      objective: "吸引附近學生",
      audience: "附近大學生",
      channels: ["Instagram"],
      deliverables: ["文案", "拍攝清單"],
      keyFacts: [],
      deadline: "2027-01-05",
    });
    expect(suggestCampaignContextUpdate("取消截止日期。", current)).toEqual({ ...current, deadline: null });
    expect(suggestCampaignContextUpdate("幫我寫短一點的文案。", current)).toBeNull();
  });

  it("separates field instructions and never infers an unstated year or channel change", () => {
    const current = suggestCampaignContext(
      "Launch brunch for students on Instagram and Reels, deadline 2026-12-20.",
    )!;
    for (const text of ["Remove the deadline and focus on Instagram.", "取消截止日期，平台改為 Instagram。"]) {
      expect(suggestCampaignContextUpdate(text, current)).toEqual({ ...current, deadline: null, channels: ["Instagram"] });
    }
    expect(suggestCampaignContextUpdate("Drop Reels and change audience to YouTube fans", current))
      .toEqual({ ...current, channels: ["Instagram"], audience: "YouTube fans" });
    expect(suggestCampaignContextUpdate("Remove the deadline and drop Instagram and Reels.", current))
      .toEqual({ ...current, deadline: null, channels: [] });
    expect(suggestCampaignContextUpdate("改為 2027-03-01 拍攝，截止日期改為 1月5日。", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Deadline to 5 January. Shoot on 2027-01-01.", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Change deadline to January 5, 2027", current)?.deadline).toBe("2027-01-05");
    expect(suggestCampaignContextUpdate("Remove the Instagram caption.", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Don't change the audience to students or remove Instagram.", current)).toBeNull();
    expect(suggestCampaignContextUpdate("不要更改受眾，保留 Instagram。", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Write a caption for the TikTok channel.", current)).toBeNull();
  });

  it("preserves custom deliverables next to known ones and stops at the next instruction", () => {
    const current = suggestCampaignContext("Launch brunch for students on Instagram.")!;
    expect(suggestCampaignContextUpdate(
      "Change deliverables to Caption, 30-second teaser and shot list and change the deadline to 2027-01-05.", current,
    )).toEqual({ ...current, deliverables: ["Caption", "30-second teaser", "Shot list"], deadline: "2027-01-05" });
    expect(suggestCampaignContextUpdate("交付內容改為文案、30 秒預告和拍攝清單，平台改為小紅書。", current))
      .toEqual({ ...current, deliverables: ["文案", "30 秒預告", "拍攝清單"], channels: ["Xiaohongshu"] });
  });

  it("does not treat the new goal or an instruction to keep a campaign as a fresh launch", () => {
    const current = suggestCampaignContext("Launch brunch for students on Instagram.")!;
    for (const [message, objective] of [
      ["Change the goal to promote tea on TikTok.", "promote tea on TikTok"],
      ["目標改為推廣茶餐給小紅書用戶。", "推廣茶餐給小紅書用戶"],
    ]) {
      expect(suggestCampaignContext(message)).toBeNull();
      expect(suggestCampaignContextUpdate(message, current)).toEqual({ ...current, objective });
    }
    expect(suggestCampaignContextUpdate("Don't remove the deadline and drop Instagram.", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Do not change the goal and remove Instagram.", current)).toBeNull();
    expect(suggestCampaignContextUpdate("Could you change the deadline to 2027-02-04?", current))
      .toEqual({ ...current, deadline: "2027-02-04" });
    expect(suggestCampaignContextUpdate("請把截止日期改為2027年2月4日。", current))
      .toEqual({ ...current, deadline: "2027-02-04" });
  });

  it("keeps the same draft when no correction changes a field", () => {
    const context = createCampaignContext({
      scope: "creator-studio",
      id: "campaign-weekend",
      revision: 2,
      updatedAt: "2026-12-17T00:00:00Z",
      title: "Weekend brunch",
      objective: "Bring nearby office workers in",
      audience: "Hong Kong office workers",
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
    });
    const draft = campaignDraftFromContext(context);
    expect(draft).toEqual({
      title: "Weekend brunch",
      objective: "Bring nearby office workers in",
      audience: "Hong Kong office workers",
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
    });
    expect(suggestCampaignContextUpdate("Focus only on Instagram and Reels.", draft)).toBeNull();
  });
});
