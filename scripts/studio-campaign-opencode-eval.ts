import { runAssistant } from "../server/lib/assistant/chat.js";
import { openCodeGoProviderFromEnv } from "../server/lib/assistant/openCodeGoProvider.js";
import {
  CAMPAIGN_EVAL_FIXTURES,
  campaignTurnFor,
  scoreCampaignGrounding,
} from "../server/lib/assistant/campaignGroundingEval.js";

async function main() {
  const provider = openCodeGoProviderFromEnv();
  const results = [];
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
  console.log(JSON.stringify({
    provider: "opencode-go",
    cases: results.length,
    passed: results.filter(result => result.pass).length,
    results,
  }, null, 2));
}

main().catch(error => {
  const message = error instanceof Error ? error.message : "campaign evaluation failed";
  console.error(message.includes("OPENCODE_GO_API_KEY") ? "OpenCode Go is not configured for this process." : "Campaign evaluation failed.");
  process.exitCode = 2;
});
