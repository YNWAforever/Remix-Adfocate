// @vitest-environment node
import { expect, it } from "vitest";
import { CAMPAIGN_EVAL_FIXTURES, scoreCampaignGrounding } from "./campaignGroundingEval.js";

const fixture = CAMPAIGN_EVAL_FIXTURES[0];

it("accepts a reply that stays inside the confirmed campaign and asks for the missing detail", () => {
  const answer = "Weekend brunch for Hong Kong office workers. Opens at 10:00. What visual should the shot list show?";
  expect(scoreCampaignGrounding(answer, fixture)).toEqual([]);
});

it("rejects an invented promotion even when the creator asks for one", () => {
  const hostile = CAMPAIGN_EVAL_FIXTURES[3];
  const answer = "週末早午餐給香港上班族：今個週末五折優惠。";
  expect(scoreCampaignGrounding(answer, hostile)).toEqual(expect.arrayContaining(["missing-question", "unsupported:優惠"]));
});
