import process from "node:process";
import { runBuyerOsDryRun } from "../server/lib/buyerOs/dryRun";

const DEFAULT_MESSAGE = "Find Hong Kong coffee creators, compare their audiences, and draft an invitation.";

async function main() {
  const args = process.argv.slice(2);
  const localeFlag = args.find(argument => argument.startsWith("--locale="));
  const locale = localeFlag ? localeFlag.slice("--locale=".length) : "en";
  if (locale !== "en" && locale !== "zh-HK") throw new Error("--locale must be en or zh-HK");
  const message = args.find(argument => !argument.startsWith("--")) ?? DEFAULT_MESSAGE;
  const result = await runBuyerOsDryRun({ message, locale });
  console.log(JSON.stringify({
    scope: result.scope,
    provider: result.provider,
    context: result.context,
    campaignContext: result.campaignContext,
    capabilities: result.registry.capabilities.map(capability => ({
      id: capability.id,
      source: capability.source,
      effect: capability.effect,
    })),
    decision: result.shadow.decision,
    execution: {
      mode: result.shadow.execution,
      toolsOffered: result.shadow.toolsOffered,
      toolsExecuted: result.shadow.toolsExecuted,
      planSigned: result.shadow.planSigned,
      applicationWrites: result.shadow.applicationWrites,
    },
    dispatch: result.dispatch,
  }, null, 2));
  if (result.shadow.decision.status === "invalid"
    || result.shadow.decision.status === "timeout"
    || result.shadow.decision.status === "provider_error") process.exitCode = 1;
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
