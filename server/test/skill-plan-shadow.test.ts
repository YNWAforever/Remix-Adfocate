// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CREATOR_STUDIO_PLAN_SCOPE,
  createPlanningContextManifest,
} from "../../src/lib/planning/contracts.js";
import type { AssistantProvider } from "../lib/assistant/chat.js";
import {
  createEvaluationPlanner,
  skillPlanRoutingCases,
} from "../lib/assistant/skillPlanEvaluation.js";
import { runSkillPlanShadowEvaluation } from "../lib/assistant/skillPlanShadowEvaluation.js";
import {
  runShadowSkillPlanner,
  SHADOW_PLANNER_DEFAULT_TIMEOUT_MS,
  SHADOW_PLANNER_MAX_RESPONSE_CHARS,
} from "../lib/assistant/skillPlanShadow.js";
import { buildPlanSkillRegistry } from "../lib/assistant/skillPlanner.js";

const registry = buildPlanSkillRegistry().capabilityRegistry;
const context = createPlanningContextManifest({
  scope: CREATOR_STUDIO_PLAN_SCOPE,
  contextVersion: "studio:shadow-test",
  metadata: {
    title: "Coffee brief",
    topic: "creation",
    brandName: "Island Coffee",
    hasMission: false,
    sourceCount: 1,
    hasMemoryPreferences: false,
  },
});

function providerWith(chat: AssistantProvider["chat"]): AssistantProvider {
  return { embed: async () => [], chat };
}

describe("shadow Skill Planner adapter", () => {
  it("measures latency and reported usage without dispatching or signing anything", async () => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === "en-plan-earnings-notifications")!;
    let clockIndex = 0;
    const ticks = [100, 100.432];
    const chat = vi.fn<AssistantProvider["chat"]>(async opts => {
      expect(opts.tools).toEqual([]);
      return {
        content: JSON.stringify({
          needs_plan: true,
          intent: "Check earnings and notifications.",
          steps: [
            { kind: "lookup", skillId: "get_my_earnings", title: "Check earnings", detail: "Reads earnings" },
            { kind: "lookup", skillId: "get_my_notifications", title: "Check notifications", detail: "Reads notifications" },
          ],
        }),
        toolCalls: [],
        usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 },
      };
    });
    const evaluation = await runSkillPlanShadowEvaluation({
      planner: providerWith(chat),
      providerName: "reported-usage-fixture",
      cases: [testCase],
      now: () => ticks[clockIndex++],
    });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(evaluation.passed).toBe(true);
    expect(evaluation.provider).toBe("reported-usage-fixture");
    expect(evaluation.report.total).toBe(1);
    expect(evaluation.report.results[0].latencyMs).toBe(0.432);
    expect(evaluation.report.latency).toMatchObject({ samples: 1, planSamples: 1, planMedianMs: 0.432 });
    expect(evaluation.report.usage).toEqual({
      reportedCases: 1,
      unavailableCases: 0,
      inputTokenCases: 1,
      outputTokenCases: 1,
      totalTokenCases: 1,
      inputTokens: 12,
      outputTokens: 3,
      totalTokens: 15,
    });
    expect(evaluation.report.execution).toEqual({
      mode: "shadow_only",
      toolsOffered: 0,
      toolsExecuted: 0,
      plansSigned: 0,
      applicationWrites: 0,
    });
  });

  it("reports unavailable usage honestly when a provider omits it", async () => {
    const run = await runShadowSkillPlanner({
      provider: createEvaluationPlanner(),
      message: "What is my points balance?",
      locale: "en",
      context,
      registry,
    });
    expect(run.decision).toEqual({ status: "direct" });
    expect(run.usage).toEqual({ status: "unavailable", reason: "provider_did_not_report_usage" });
    expect(run.rejectedToolCalls).toBe(0);
    expect(run.toolsOffered).toBe(0);
    expect(run.toolsExecuted).toBe(0);
    expect(run.planSigned).toBe(false);
    expect(run.applicationWrites).toBe(0);
    const partial = await runShadowSkillPlanner({
      provider: providerWith(async () => ({
        content: JSON.stringify({ needs_plan: false }),
        toolCalls: [],
        usage: { totalTokens: 4 },
      })),
      message: "What is my points balance?",
      locale: "en",
      context,
      registry,
    });
    expect(partial.usage).toEqual({
      status: "reported",
      inputTokens: null,
      outputTokens: null,
      totalTokens: 4,
    });
  });

  it("enforces a bounded deadline even when a provider ignores the abort signal", async () => {
    let signal: AbortSignal | undefined;
    const neverResolves = vi.fn<AssistantProvider["chat"]>(opts => {
      signal = opts.signal;
      return new Promise(() => {});
    });
    const run = await runShadowSkillPlanner({
      provider: providerWith(neverResolves),
      message: "Check my points and draft a caption.",
      locale: "en",
      context,
      registry,
      timeoutMs: 25,
    });
    expect(run.decision).toEqual({ status: "timeout" });
    expect(signal?.aborted).toBe(true);
    expect(run.usage).toEqual({ status: "unavailable", reason: "provider_did_not_report_usage" });
    expect(run.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("keeps the default timeout bounded and treats provider failures as data", async () => {
    expect(SHADOW_PLANNER_DEFAULT_TIMEOUT_MS).toBe(8_000);
    const run = await runShadowSkillPlanner({
      provider: providerWith(async () => {
        throw new Error("network\nsecret 502");
      }),
      message: "Check my points and draft a caption.",
      locale: "en",
      context,
      registry,
    });
    expect(run.decision).toEqual({ status: "provider_error", reason: "network secret 502" });
    expect(run.toolsExecuted).toBe(0);
    expect(run.applicationWrites).toBe(0);
  });

  it("rejects tool calls, extra fields, oversized output and malformed JSON without execution", async () => {
    const cases: Array<[string, { content: string | null; toolCalls: Array<{ id: string; name: string; arguments: string }> }, string]> = [
      [
        "tool-call",
        {
          content: JSON.stringify({ needs_plan: false }),
          toolCalls: [{ id: "bad", name: "get_my_points", arguments: "{}" }],
        },
        "planner_tool_call_rejected",
      ],
      ["strict-direct", { content: JSON.stringify({ needs_plan: false, token: "hidden" }), toolCalls: [] }, "unexpected_fields"],
      [
        "strict-step",
        {
          content: JSON.stringify({
            needs_plan: true,
            intent: "Check points.",
            steps: [{ kind: "lookup", skillId: "get_my_points", title: "Points", detail: "Balance", token: "no" }],
          }),
          toolCalls: [],
        },
        "unexpected_fields",
      ],
      ["oversized", { content: " ".repeat(SHADOW_PLANNER_MAX_RESPONSE_CHARS + 1), toolCalls: [] }, "response_too_large"],
      ["empty", { content: "", toolCalls: [] }, "empty_response"],
      ["malformed", { content: "not json", toolCalls: [] }, "invalid_json"],
      [
        "write-skill",
        {
          content: JSON.stringify({
            needs_plan: true,
            intent: "Save a brief.",
            steps: [{ kind: "lookup", skillId: "save_brief", title: "Save", detail: "Writes" }],
          }),
          toolCalls: [],
        },
        "disallowed_skill",
      ],
    ];
    for (const [label, reply, reason] of cases) {
      const chat = vi.fn<AssistantProvider["chat"]>(async () => reply);
      const run = await runShadowSkillPlanner({
        provider: providerWith(chat),
        message: "Check my points and draft a caption.",
        locale: "en",
        context,
        registry,
      });
      expect(run.decision, label).toEqual({ status: "invalid", reason });
      expect(run.toolsOffered, label).toBe(0);
      expect(run.toolsExecuted, label).toBe(0);
      expect(run.planSigned, label).toBe(false);
      expect(run.applicationWrites, label).toBe(0);
      expect(chat.mock.calls[0][0].tools, label).toEqual([]);
      if (label === "tool-call") expect(run.rejectedToolCalls).toBe(1);
    }
  });

  it("runs the 120-case bilingual comparison with separate routing telemetry", async () => {
    const evaluation = await runSkillPlanShadowEvaluation({
      planner: createEvaluationPlanner(),
      providerName: "deterministic-shadow-fixture",
    });
    expect(evaluation.passed).toBe(true);
    expect(evaluation.failures).toEqual([]);
    expect(evaluation.report.total).toBe(120);
    expect(evaluation.report.passed).toBe(120);
    expect(evaluation.report.failed).toEqual([]);
    expect(evaluation.report.shadow).toMatchObject({
      passed: 120,
      simpleDirectRate: 1,
      planRecall: 1,
      invalidResponses: 0,
      timeouts: 0,
      providerErrors: 0,
      rejectedToolCalls: 0,
      stepMismatches: 0,
    });
    expect(evaluation.report.agreement).toEqual({ matched: 120, total: 120, rate: 1 });
    expect(evaluation.report.byLocale).toEqual([
      { locale: "en", total: 60, passed: 60, directTotal: 30, directMatched: 30, planTotal: 30, planMatched: 30 },
      { locale: "zh-HK", total: 60, passed: 60, directTotal: 30, directMatched: 30, planTotal: 30, planMatched: 30 },
    ]);
    expect(evaluation.report.usage).toEqual({
      reportedCases: 0,
      unavailableCases: 120,
      inputTokenCases: 0,
      outputTokenCases: 0,
      totalTokenCases: 0,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
    expect(evaluation.gates.every(gate => gate.passed)).toBe(true);
    expect(evaluation.gates.map(gate => gate.name)).toEqual([
      "simple_direct_rate",
      "plan_recall",
      "failed_cases",
      "baseline_agreement",
      "invalid_responses",
      "timeout_responses",
      "provider_errors",
      "plan_median_latency_ms",
    ]);
  });

  it("surfaces invalid shadow output as a failed comparison without invoking an executor", async () => {
    const cases = ["en-simple-caption", "en-points-briefs-caption"]
      .map(id => skillPlanRoutingCases.find(entry => entry.id === id)!);
    const planner = providerWith(async () => ({ content: "not json", toolCalls: [] }));
    const evaluation = await runSkillPlanShadowEvaluation({ planner, cases });
    expect(evaluation.passed).toBe(false);
    expect(evaluation.failures).toContain("invalid_responses");
    expect(evaluation.failures).toContain("baseline_agreement");
    expect(evaluation.report.baseline).toMatchObject({ passed: 2, simpleDirectRate: 1, planRecall: 1 });
    expect(evaluation.report.shadow.invalidResponses).toBe(2);
    expect(evaluation.report.passed).toBe(0);
    expect(evaluation.report.execution.toolsExecuted).toBe(0);
  });

  it("records comparison-level timeouts without hanging the evaluation", async () => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === "en-missions-caption")!;
    const evaluation = await runSkillPlanShadowEvaluation({
      planner: providerWith(() => new Promise(() => {})),
      cases: [testCase],
      timeoutMs: 25,
    });
    expect(evaluation.passed).toBe(false);
    expect(evaluation.failures).toContain("timeout_responses");
    expect(evaluation.report.shadow).toMatchObject({ timeouts: 1, passed: 0 });
    expect(evaluation.report.results[0].shadowRoute).toBe("timeout");
    expect(evaluation.report.execution.toolsExecuted).toBe(0);
  });

  it("keeps production entrypoints independent of shadow evaluation and Buyer OS dry runs", () => {
    for (const file of [
      "api/index.ts",
      "server/app.ts",
      "server/routes/assistant.ts",
      "server/lib/assistant/chat.ts",
    ]) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/skillPlanShadow|skillPlanShadowEvaluation|buyerOs|runShadowSkillPlanner|openCodeGoProvider|createSkillPlannerPreviewRuntime|createOpenCodeGoProvider/);
    }
  });
});
