import type { ChatMessage, ChatUsage } from "../llm.js";
import type { PlanningCapabilityRegistry, PlanningContextManifest } from "../../../src/lib/planning/contracts.js";
import type { CampaignContext } from "../../../src/lib/planning/campaignContext.js";
import type { PlanContinuation, SkillPlanLocale, SkillPlanStep } from "../../../src/lib/studio/skillPlan.js";
import type { AssistantProvider } from "./chat.js";
import { buildPlanMessages, parsePlannerResponse } from "./skillPlanner.js";

export const SHADOW_PLANNER_DEFAULT_TIMEOUT_MS = 8_000;
export const SHADOW_PLANNER_MAX_TIMEOUT_MS = 30_000;
export const SHADOW_PLANNER_MAX_RESPONSE_CHARS = 16_000;

export type ShadowTokenUsage =
  | Readonly<{
    status: "reported";
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
  }>
  | Readonly<{
    status: "unavailable";
    reason: "provider_did_not_report_usage";
  }>;

export type ShadowPlanDecision =
  | Readonly<{ status: "direct" }>
  | Readonly<{ status: "plan"; intent: string; steps: SkillPlanStep[] }>
  | Readonly<{ status: "invalid"; reason: string }>
  | Readonly<{ status: "timeout" }>
  | Readonly<{ status: "provider_error"; reason: string }>;

export type ShadowPlanRun = Readonly<{
  decision: ShadowPlanDecision;
  latencyMs: number;
  usage: ShadowTokenUsage;
  rejectedToolCalls: number;
  execution: "shadow_only";
  toolsOffered: 0;
  toolsExecuted: 0;
  planSigned: false;
  applicationWrites: 0;
}>;

function unavailableUsage(): ShadowTokenUsage {
  return { status: "unavailable", reason: "provider_did_not_report_usage" };
}

function reportedTokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000
    ? value
    : null;
}

function normalizeUsage(usage: ChatUsage | undefined): ShadowTokenUsage {
  if (!usage || typeof usage !== "object" || Array.isArray(usage)) return unavailableUsage();
  const inputTokens = reportedTokenCount(usage.inputTokens);
  const outputTokens = reportedTokenCount(usage.outputTokens);
  const totalTokens = reportedTokenCount(usage.totalTokens);
  if (inputTokens === null && outputTokens === null && totalTokens === null) return unavailableUsage();
  return { status: "reported", inputTokens, outputTokens, totalTokens };
}

function stripJsonFence(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

function exactKeys(value: object, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  return required.every(key => Object.prototype.hasOwnProperty.call(value, key))
    && keys.every(key => allowed.has(key));
}

function strictShapeReason(content: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFence(content));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const raw = parsed as Record<string, unknown>;
  if (raw.needs_plan === false) return exactKeys(raw, ["needs_plan"]) ? null : "unexpected_fields";
  if (raw.needs_plan !== true || !Array.isArray(raw.steps)) return null;
  if (!exactKeys(raw, ["needs_plan", "intent", "steps"])) return "unexpected_fields";
  for (const step of raw.steps) {
    if (!step || typeof step !== "object" || Array.isArray(step)) return null;
    const entry = step as Record<string, unknown>;
    if (entry.kind === "lookup") {
      if (!exactKeys(entry, ["kind", "skillId", "title", "detail"])) return "unexpected_fields";
    } else if (entry.kind === "creative") {
      if (!exactKeys(entry, ["kind", "title", "detail"])) return "unexpected_fields";
    }
  }
  return null;
}

function providerErrorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  let cleaned = "";
  for (const char of message) {
    const code = char.codePointAt(0) ?? 0;
    cleaned += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 160)
    || "provider_error";
}

function timeoutValue(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return SHADOW_PLANNER_DEFAULT_TIMEOUT_MS;
  return Math.min(SHADOW_PLANNER_MAX_TIMEOUT_MS, Math.max(1, Math.floor(value)));
}

/**
 * Runs one planning call in shadow mode: JSON plan output only, zero tool exposure, zero execution,
 * no signing and no application writes. Production chat must not call this module.
 */
export async function runShadowSkillPlanner(input: {
  provider: AssistantProvider;
  message: string;
  locale: SkillPlanLocale;
  context: PlanningContextManifest;
  registry: PlanningCapabilityRegistry;
  history?: ReadonlyArray<Pick<ChatMessage, "role" | "content">>;
  continuation?: PlanContinuation;
  campaignContext?: CampaignContext;
  timeoutMs?: number;
  now?: () => number;
}): Promise<ShadowPlanRun> {
  const messages = buildPlanMessages({
    message: input.message,
    locale: input.locale,
    context: input.context,
    history: input.history ?? [],
    registry: input.registry,
    ...(input.campaignContext ? { campaignContext: input.campaignContext } : {}),
    ...(input.continuation ? { continuation: input.continuation } : {}),
  });
  const allowedSkillIds = new Set(input.registry.capabilities.map(capability => capability.id));
  const clock = input.now ?? (() => performance.now());
  const started = clock();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = timeoutValue(input.timeoutMs);
  const request = Promise.resolve()
    .then(() => input.provider.chat({ messages, tools: [], signal: controller.signal }))
    .then(
      reply => ({ kind: "reply" as const, reply }),
      error => ({ kind: "error" as const, error }),
    );
  const timedOut = new Promise<{ kind: "timeout" }>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ kind: "timeout" });
    }, timeout);
  });
  const settled = await Promise.race([request, timedOut]);
  if (timer) clearTimeout(timer);
  const latencyMs = Math.max(0, Math.round((clock() - started) * 1000) / 1000);
  const base = {
    latencyMs,
    execution: "shadow_only" as const,
    toolsOffered: 0 as const,
    toolsExecuted: 0 as const,
    planSigned: false as const,
    applicationWrites: 0 as const,
  };
  if (settled.kind === "timeout") {
    return {
      ...base,
      decision: { status: "timeout" },
      usage: unavailableUsage(),
      rejectedToolCalls: 0,
    };
  }
  if (settled.kind === "error") {
    return {
      ...base,
      decision: { status: "provider_error", reason: providerErrorReason(settled.error) },
      usage: unavailableUsage(),
      rejectedToolCalls: 0,
    };
  }
  const reply = settled.reply;
  if (!reply || typeof reply !== "object" || Array.isArray(reply) || !Array.isArray(reply.toolCalls)) {
    return {
      ...base,
      decision: { status: "invalid", reason: "invalid_reply" },
      usage: unavailableUsage(),
      rejectedToolCalls: 0,
    };
  }
  const usage = normalizeUsage(reply.usage);
  if (reply.toolCalls.length) {
    return {
      ...base,
      decision: { status: "invalid", reason: "planner_tool_call_rejected" },
      usage,
      rejectedToolCalls: reply.toolCalls.length,
    };
  }
  if (typeof reply.content !== "string") {
    return {
      ...base,
      decision: { status: "invalid", reason: "empty_response" },
      usage,
      rejectedToolCalls: 0,
    };
  }
  if (reply.content.length > SHADOW_PLANNER_MAX_RESPONSE_CHARS) {
    return {
      ...base,
      decision: { status: "invalid", reason: "response_too_large" },
      usage,
      rejectedToolCalls: 0,
    };
  }
  if (!reply.content.trim()) {
    return {
      ...base,
      decision: { status: "invalid", reason: "empty_response" },
      usage,
      rejectedToolCalls: 0,
    };
  }
  const parsed = parsePlannerResponse(reply.content, allowedSkillIds);
  if (parsed.status === "invalid") {
    return {
      ...base,
      decision: { status: "invalid", reason: parsed.reason },
      usage,
      rejectedToolCalls: 0,
    };
  }
  const unexpected = strictShapeReason(reply.content);
  if (unexpected) {
    return {
      ...base,
      decision: { status: "invalid", reason: unexpected },
      usage,
      rejectedToolCalls: 0,
    };
  }
  return {
    ...base,
    decision: parsed.status === "none"
      ? { status: "direct" }
      : { status: "plan", intent: parsed.intent, steps: parsed.steps },
    usage,
    rejectedToolCalls: 0,
  };
}
