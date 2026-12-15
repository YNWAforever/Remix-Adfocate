import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";
import type { AssistantProvider } from "../server/lib/assistant/chat";
import {
  baselineSkillPlanRoutingProvider,
  runSkillPlanRoutingProvider,
  type SkillPlanRoutingProvider,
} from "../server/lib/assistant/skillPlanRoutingRunner";

function asAssistantProvider(value: unknown): AssistantProvider | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { chat?: unknown; embed?: unknown };
  if (typeof record.chat !== "function") return null;
  const embed = typeof record.embed === "function"
    ? record.embed as AssistantProvider["embed"]
    : async () => [];
  return { chat: record.chat as AssistantProvider["chat"], embed };
}

function asRoutingProvider(value: unknown): SkillPlanRoutingProvider | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if ("planner" in record) {
    const planner = asAssistantProvider(record.planner);
    if (!planner) return null;
    const executor = record.executor === undefined ? undefined : asAssistantProvider(record.executor);
    if (record.executor !== undefined && !executor) return null;
    return {
      ...(typeof record.name === "string" ? { name: record.name } : {}),
      planner,
      ...(executor ? { executor } : {}),
    };
  }
  const planner = asAssistantProvider(value);
  return planner ? { planner } : null;
}

async function loadProvider(modulePath: string): Promise<SkillPlanRoutingProvider> {
  const loaded = await import(pathToFileURL(resolve(process.cwd(), modulePath)).href) as {
    default?: unknown;
    createSkillPlanProvider?: unknown;
  };
  const factory = loaded.createSkillPlanProvider ?? loaded.default;
  if (typeof factory !== "function") throw new Error("Provider module must export createSkillPlanProvider() or a default function");
  const provider = asRoutingProvider(await factory());
  if (!provider) throw new Error("Provider module must return a planner provider or { planner, executor? }");
  return provider;
}

async function main() {
  // Process-local key for offline token evaluation only. This script never enables production.
  if (!process.env.PROPOSAL_SIGNING_KEY) process.env.PROPOSAL_SIGNING_KEY = randomBytes(32).toString("base64");
  const args = process.argv.slice(2);
  const modulePath = args.find(arg => !arg.startsWith("--"));
  const provider = modulePath ? await loadProvider(modulePath) : baselineSkillPlanRoutingProvider();
  const evaluation = await runSkillPlanRoutingProvider(provider);
  console.log(JSON.stringify(evaluation, null, 2));
  if (!evaluation.passed) process.exitCode = 1;
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
