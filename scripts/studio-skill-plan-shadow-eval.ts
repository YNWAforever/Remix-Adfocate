import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";
import type { AssistantProvider } from "../server/lib/assistant/chat";
import { createEvaluationPlanner } from "../server/lib/assistant/skillPlanEvaluation";
import { runSkillPlanShadowEvaluation } from "../server/lib/assistant/skillPlanShadowEvaluation";

function asAssistantProvider(value: unknown): AssistantProvider | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { chat?: unknown; embed?: unknown };
  if (typeof record.chat !== "function") return null;
  const embed = typeof record.embed === "function"
    ? record.embed as AssistantProvider["embed"]
    : async () => [];
  return { chat: record.chat as AssistantProvider["chat"], embed };
}

async function loadProvider(modulePath: string): Promise<AssistantProvider> {
  const loaded = await import(pathToFileURL(resolve(process.cwd(), modulePath)).href) as {
    default?: unknown;
    createSkillPlanProvider?: unknown;
  };
  const factory = loaded.createSkillPlanProvider ?? loaded.default;
  if (typeof factory !== "function") {
    throw new Error("Provider module must export createSkillPlanProvider() or a default function");
  }
  const value = await factory();
  if (value && typeof value === "object" && "planner" in value) {
    const planner = asAssistantProvider((value as { planner?: unknown }).planner);
    if (planner) return planner;
  }
  const provider = asAssistantProvider(value);
  if (!provider) throw new Error("Provider module must return an AssistantProvider or { planner }");
  return provider;
}

function numericFlag(args: readonly string[], name: string): number | undefined {
  const prefix = `--${name}=`;
  const found = args.find(argument => argument.startsWith(prefix));
  if (!found) return undefined;
  const value = Number(found.slice(prefix.length));
  if (!Number.isFinite(value) || value < 1) throw new Error(`${prefix} must be a positive number`);
  return Math.floor(value);
}

async function main() {
  const args = process.argv.slice(2);
  const modulePath = args.find(argument => !argument.startsWith("--"));
  const timeoutMs = numericFlag(args, "timeout-ms");
  const maxMedianPlanLatencyMs = numericFlag(args, "median-budget-ms");
  const provider = modulePath ? await loadProvider(modulePath) : createEvaluationPlanner();
  const evaluation = await runSkillPlanShadowEvaluation({
    planner: provider,
    providerName: modulePath ? "explicit-shadow-provider-module" : "deterministic-shadow-fixture",
    timeoutMs,
    maxMedianPlanLatencyMs,
  });
  console.log(JSON.stringify(evaluation, null, 2));
  if (!evaluation.passed) process.exitCode = 1;
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
