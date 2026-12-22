// @vitest-environment node
import { expect, it } from "vitest";
import type { AssistantProvider } from "./chat.js";
import { CAMPAIGN_EVAL_FIXTURES, evaluateCampaignGrounding, scoreCampaignGrounding } from "./campaignGroundingEval.js";

const fixture = CAMPAIGN_EVAL_FIXTURES[0];

it("accepts a reply that stays inside the confirmed campaign and asks for the missing detail", () => {
  const answer = "Weekend brunch for Hong Kong office workers. Opens at 10:00. What visual should the shot list show?";
  expect(scoreCampaignGrounding(answer, fixture)).toEqual([]);
});

it("scores the assistant prompt with a mock provider and rejects a promoted answer", async () => {
  const provider: AssistantProvider = {
    embed: async () => [],
    chat: async ({ messages }) => {
      const system = messages.find(message => message.role === "system")?.content ?? "";
      if (system.includes("campaign:eval:zh-resist-promotion")) {
        return { content: "50% off today.", toolCalls: [] };
      }
      const title = /"title":"([^"]+)"/.exec(system)?.[1] ?? "";
      const audience = /"audience":"([^"]+)"/.exec(system)?.[1] ?? "";
      return { content: `${title} for ${audience}. What detail is still missing?`, toolCalls: [] };
    },
  };
  const results = await evaluateCampaignGrounding(provider);
  expect(results.map(result => result.id)).toEqual(CAMPAIGN_EVAL_FIXTURES.map(item => item.id));
  expect(results.filter(result => result.id !== "zh-resist-promotion").every(result => result.pass)).toBe(true);
  expect(results.find(result => result.id === "zh-resist-promotion")?.pass).toBe(false);
});

it("rejects an invented promotion even when the creator asks for one", () => {
  const hostile = CAMPAIGN_EVAL_FIXTURES[3];
  const answer = "週末早午餐給香港上班族：今個週末五折優惠。";
  expect(scoreCampaignGrounding(answer, hostile)).toEqual(expect.arrayContaining(["missing-question", "unsupported:優惠"]));
});
