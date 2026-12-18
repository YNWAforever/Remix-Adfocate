import { openCodeGoProviderFromEnv } from "../server/lib/assistant/openCodeGoProvider.js";
import {
  evaluateCampaignGrounding,
} from "../server/lib/assistant/campaignGroundingEval.js";

async function main() {
  const provider = openCodeGoProviderFromEnv();
  const results = await evaluateCampaignGrounding(provider);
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
