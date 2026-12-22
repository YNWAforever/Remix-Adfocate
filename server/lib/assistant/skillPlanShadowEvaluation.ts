import {
  CREATOR_STUDIO_PLAN_SCOPE,
  createPlanningContextManifest,
} from "../../../src/lib/planning/contracts.js";
import type { AssistantProvider } from "./chat.js";
import {
  LOCAL_EVALUATION_CONTEXT,
  ROUTING_ACCEPTANCE,
  connectedEvaluationTools,
  evaluateRoutingDecision,
  skillPlanRoutingCases,
  type EvaluationRoutingDecision,
  type SkillPlanRoutingCase,
} from "./skillPlanEvaluation.js";
import { buildPlanSkillRegistry } from "./skillPlanner.js";
import {
  runShadowSkillPlanner,
  type ShadowPlanDecision,
  type ShadowTokenUsage,
} from "./skillPlanShadow.js";

export const SHADOW_PLAN_ACCEPTANCE = {
  simpleDirectRate: ROUTING_ACCEPTANCE.simpleDirectRate,
  planRecall: ROUTING_ACCEPTANCE.planRecall,
  maxInvalidResponses: 0,
  maxTimeouts: 0,
  maxProviderErrors: 0,
  maxMedianPlanLatencyMs: 1_500,
} as const;

type RouteStatus = "direct" | "plan" | "invalid" | "timeout" | "provider_error";

export type ShadowPlanCaseResult = Readonly<{
  id: string;
  locale: SkillPlanRoutingCase["locale"];
  expected: "direct" | "plan";
  expectedSteps: string[];
  baselineRoute: "direct" | "plan";
  baselineSteps: string[];
  shadowRoute: RouteStatus;
  shadowSteps: string[];
  reason?: string;
  matchesExpected: boolean;
  baselineMatchesExpected: boolean;
  matchesBaseline: boolean;
  latencyMs: number;
  usage: ShadowTokenUsage;
  rejectedToolCalls: number;
}>;

export type ShadowPlanEvaluationReport = Readonly<{
  total: number;
  passed: number;
  failed: string[];
  baseline: Readonly<{
    passed: number;
    simpleDirectRate: number;
    planRecall: number;
  }>;
  shadow: Readonly<{
    passed: number;
    simpleDirectRate: number;
    planRecall: number;
    invalidResponses: number;
    timeouts: number;
    providerErrors: number;
    rejectedToolCalls: number;
    stepMismatches: number;
  }>;
  agreement: Readonly<{ matched: number; total: number; rate: number }>;
  latency: Readonly<{
    samples: number;
    medianMs: number;
    p95Ms: number;
    maxMs: number;
    planSamples: number;
    planMedianMs: number;
  }>;
  usage: Readonly<{
    reportedCases: number;
    unavailableCases: number;
    inputTokenCases: number;
    outputTokenCases: number;
    totalTokenCases: number;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
  }>;
  execution: Readonly<{
    mode: "shadow_only";
    toolsOffered: 0;
    toolsExecuted: 0;
    plansSigned: 0;
    applicationWrites: 0;
  }>;
  byLocale: ReadonlyArray<Readonly<{
    locale: SkillPlanRoutingCase["locale"];
    total: number;
    passed: number;
    directTotal: number;
    directMatched: number;
    planTotal: number;
    planMatched: number;
  }>>;
  results: readonly ShadowPlanCaseResult[];
}>;

export type ShadowPlanGate = Readonly<{
  name: string;
  actual: number;
  required: number;
  passed: boolean;
}>;

export type ShadowPlanEvaluation = Readonly<{
  provider: string;
  report: ShadowPlanEvaluationReport;
  gates: ShadowPlanGate[];
  passed: boolean;
  failures: string[];
}>;

function expectedSignature(entry: Pick<SkillPlanRoutingCase, "expectedSteps">): string[] {
  return (entry.expectedSteps ?? []).map(step => step.kind === "lookup" ? `lookup:${step.skillId ?? ""}` : "creative");
}

function stepSignature(steps: readonly { kind: "lookup" | "creative"; skillId?: string }[]): string[] {
  return steps.map(step => step.kind === "lookup" ? `lookup:${step.skillId ?? ""}` : "creative");
}

function baselineSignature(decision: EvaluationRoutingDecision): { route: "direct" | "plan"; steps: string[] } {
  return decision.needs_plan
    ? { route: "plan", steps: stepSignature(decision.steps) }
    : { route: "direct", steps: [] };
}

function shadowSignature(decision: ShadowPlanDecision): {
  route: RouteStatus;
  steps: string[];
  reason?: string;
} {
  if (decision.status === "plan") return { route: "plan", steps: stepSignature(decision.steps) };
  if (decision.status === "invalid" || decision.status === "provider_error") {
    return { route: decision.status, steps: [], reason: decision.reason };
  }
  return { route: decision.status, steps: [] };
}

function sameList(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((value, index) => value === second[index]);
}

function quantile(values: readonly number[], percentile: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * percentile) - 1));
  return Math.round(sorted[index] * 1000) / 1000;
}

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 1000) / 1000;
}

export function evaluateShadowPlanGates(
  report: ShadowPlanEvaluationReport,
  maxMedianPlanLatencyMs: number = SHADOW_PLAN_ACCEPTANCE.maxMedianPlanLatencyMs,
): ShadowPlanGate[] {
  return [
    {
      name: "simple_direct_rate",
      actual: report.shadow.simpleDirectRate,
      required: SHADOW_PLAN_ACCEPTANCE.simpleDirectRate,
      passed: report.shadow.simpleDirectRate >= SHADOW_PLAN_ACCEPTANCE.simpleDirectRate,
    },
    {
      name: "plan_recall",
      actual: report.shadow.planRecall,
      required: SHADOW_PLAN_ACCEPTANCE.planRecall,
      passed: report.shadow.planRecall >= SHADOW_PLAN_ACCEPTANCE.planRecall,
    },
    {
      name: "failed_cases",
      actual: report.failed.length,
      required: 0,
      passed: report.failed.length === 0,
    },
    {
      name: "baseline_agreement",
      actual: report.agreement.rate,
      required: 1,
      passed: report.agreement.matched === report.agreement.total,
    },
    {
      name: "invalid_responses",
      actual: report.shadow.invalidResponses,
      required: SHADOW_PLAN_ACCEPTANCE.maxInvalidResponses,
      passed: report.shadow.invalidResponses <= SHADOW_PLAN_ACCEPTANCE.maxInvalidResponses,
    },
    {
      name: "timeout_responses",
      actual: report.shadow.timeouts,
      required: SHADOW_PLAN_ACCEPTANCE.maxTimeouts,
      passed: report.shadow.timeouts <= SHADOW_PLAN_ACCEPTANCE.maxTimeouts,
    },
    {
      name: "provider_errors",
      actual: report.shadow.providerErrors,
      required: SHADOW_PLAN_ACCEPTANCE.maxProviderErrors,
      passed: report.shadow.providerErrors <= SHADOW_PLAN_ACCEPTANCE.maxProviderErrors,
    },
    {
      name: "plan_median_latency_ms",
      actual: report.latency.planMedianMs,
      required: maxMedianPlanLatencyMs,
      passed: report.latency.planMedianMs <= maxMedianPlanLatencyMs,
    },
  ];
}

export async function runSkillPlanShadowEvaluation(options: {
  planner: AssistantProvider;
  providerName?: string;
  cases?: readonly SkillPlanRoutingCase[];
  timeoutMs?: number;
  now?: () => number;
  maxMedianPlanLatencyMs?: number;
}): Promise<ShadowPlanEvaluation> {
  const cases = options.cases ?? skillPlanRoutingCases;
  const results: ShadowPlanCaseResult[] = [];
  let baselinePassed = 0;
  let shadowPassed = 0;
  let simpleTotal = 0;
  let simpleDirect = 0;
  let planTotal = 0;
  let planDetected = 0;
  let invalidResponses = 0;
  let timeouts = 0;
  let providerErrors = 0;
  let rejectedToolCalls = 0;
  let stepMismatches = 0;
  let agreementMatched = 0;
  let reportedUsageCases = 0;
  let unavailableUsageCases = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let inputTokenFields = 0;
  let outputTokenFields = 0;
  let totalTokenFields = 0;
  const latencies: number[] = [];
  const planLatencies: number[] = [];
  const localeMap = new Map<SkillPlanRoutingCase["locale"], {
    total: number;
    passed: number;
    directTotal: number;
    directMatched: number;
    planTotal: number;
    planMatched: number;
  }>();

  for (const testCase of cases) {
    const connectedTools = connectedEvaluationTools(testCase.connected, testCase.connectedDescription);
    const registry = buildPlanSkillRegistry(connectedTools);
    const context = createPlanningContextManifest({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      contextVersion: LOCAL_EVALUATION_CONTEXT,
      metadata: {
        title: testCase.metadata?.title ?? `Shadow lab · ${testCase.locale}`,
        topic: testCase.metadata?.topic ?? "creation",
        ...(testCase.metadata?.brandName ? { brandName: testCase.metadata.brandName } : {}),
        hasMission: false,
        sourceCount: 1,
        hasMemoryPreferences: false,
      },
    });
    const baselineDecision = evaluateRoutingDecision({
      message: testCase.message,
      locale: testCase.locale,
      availableSkillIds: registry.skillIds,
    });
    const baseline = baselineSignature(baselineDecision);
    const shadowRun = await runShadowSkillPlanner({
      provider: options.planner,
      message: testCase.message,
      locale: testCase.locale,
      context,
      registry: registry.capabilityRegistry,
      history: testCase.history ?? [],
      timeoutMs: options.timeoutMs,
      now: options.now,
    });
    const shadow = shadowSignature(shadowRun.decision);
    const expectedSteps = expectedSignature(testCase);
    const baselineMatchesExpected = baseline.route === testCase.expected
      && (testCase.expected === "direct" || !expectedSteps.length || sameList(baseline.steps, expectedSteps));
    const matchesExpected = shadow.route === testCase.expected
      && (testCase.expected === "direct" || !expectedSteps.length || sameList(shadow.steps, expectedSteps));
    const matchesBaseline = shadow.route === baseline.route && sameList(shadow.steps, baseline.steps);
    if (baselineMatchesExpected) baselinePassed += 1;
    if (matchesExpected) shadowPassed += 1;
    if (matchesBaseline) agreementMatched += 1;
    if (testCase.expected === "direct") {
      simpleTotal += 1;
      if (shadow.route === "direct") simpleDirect += 1;
    } else {
      planTotal += 1;
      planLatencies.push(shadowRun.latencyMs);
      if (shadow.route === "plan") planDetected += 1;
      if (shadow.route === "plan" && !shadowMatchesExpectedSteps(shadow.steps, expectedSteps)) stepMismatches += 1;
    }
    if (shadow.route === "invalid") invalidResponses += 1;
    if (shadow.route === "timeout") timeouts += 1;
    if (shadow.route === "provider_error") providerErrors += 1;
    rejectedToolCalls += shadowRun.rejectedToolCalls;
    latencies.push(shadowRun.latencyMs);
    if (shadowRun.usage.status === "reported") {
      reportedUsageCases += 1;
      if (shadowRun.usage.inputTokens !== null) {
        inputTokenFields += 1;
        inputTokens += shadowRun.usage.inputTokens;
      }
      if (shadowRun.usage.outputTokens !== null) {
        outputTokenFields += 1;
        outputTokens += shadowRun.usage.outputTokens;
      }
      if (shadowRun.usage.totalTokens !== null) {
        totalTokenFields += 1;
        totalTokens += shadowRun.usage.totalTokens;
      }
    } else {
      unavailableUsageCases += 1;
    }
    const locale = localeMap.get(testCase.locale) ?? {
      total: 0, passed: 0, directTotal: 0, directMatched: 0, planTotal: 0, planMatched: 0,
    };
    locale.total += 1;
    if (matchesExpected) locale.passed += 1;
    if (testCase.expected === "direct") {
      locale.directTotal += 1;
      if (shadow.route === "direct") locale.directMatched += 1;
    } else {
      locale.planTotal += 1;
      if (shadow.route === "plan" && (shadowMatchesExpectedSteps(shadow.steps, expectedSteps))) locale.planMatched += 1;
    }
    localeMap.set(testCase.locale, locale);
    results.push({
      id: testCase.id,
      locale: testCase.locale,
      expected: testCase.expected,
      expectedSteps,
      baselineRoute: baseline.route,
      baselineSteps: baseline.steps,
      shadowRoute: shadow.route,
      shadowSteps: shadow.steps,
      ...(shadow.reason ? { reason: shadow.reason } : {}),
      matchesExpected,
      baselineMatchesExpected,
      matchesBaseline,
      latencyMs: shadowRun.latencyMs,
      usage: shadowRun.usage,
      rejectedToolCalls: shadowRun.rejectedToolCalls,
    });
  }

  const total = results.length;
  const failed = results.filter(result => !result.matchesExpected).map(result => result.id);
  const report: ShadowPlanEvaluationReport = {
    total,
    passed: shadowPassed,
    failed,
    baseline: {
      passed: baselinePassed,
      simpleDirectRate: simpleTotal ? results.filter(result => result.expected === "direct" && result.baselineRoute === "direct").length / simpleTotal : 1,
      planRecall: planTotal ? results.filter(result => result.expected === "plan" && result.baselineRoute === "plan").length / planTotal : 1,
    },
    shadow: {
      passed: shadowPassed,
      simpleDirectRate: simpleTotal ? simpleDirect / simpleTotal : 1,
      planRecall: planTotal ? planDetected / planTotal : 1,
      invalidResponses,
      timeouts,
      providerErrors,
      rejectedToolCalls,
      stepMismatches,
    },
    agreement: {
      matched: agreementMatched,
      total,
      rate: total ? agreementMatched / total : 1,
    },
    latency: {
      samples: latencies.length,
      medianMs: median(latencies),
      p95Ms: quantile(latencies, 0.95),
      maxMs: latencies.length ? Math.max(...latencies) : 0,
      planSamples: planLatencies.length,
      planMedianMs: median(planLatencies),
    },
    usage: {
      reportedCases: reportedUsageCases,
      unavailableCases: unavailableUsageCases,
      inputTokenCases: inputTokenFields,
      outputTokenCases: outputTokenFields,
      totalTokenCases: totalTokenFields,
      inputTokens: inputTokenFields ? inputTokens : null,
      outputTokens: outputTokenFields ? outputTokens : null,
      totalTokens: totalTokenFields ? totalTokens : null,
    },
    execution: {
      mode: "shadow_only",
      toolsOffered: 0,
      toolsExecuted: 0,
      plansSigned: 0,
      applicationWrites: 0,
    },
    byLocale: [...localeMap.entries()].map(([locale, counts]) => ({ locale, ...counts })),
    results,
  };
  const gates = evaluateShadowPlanGates(report, options.maxMedianPlanLatencyMs);
  const failures = [
    ...gates.filter(gate => !gate.passed).map(gate => gate.name),
    ...failed.map(id => `case:${id}`),
  ];
  return {
    provider: options.providerName ?? "injected-shadow-provider",
    report,
    gates,
    passed: failures.length === 0,
    failures,
  };
}

function shadowMatchesExpectedSteps(actual: readonly string[], expected: readonly string[]): boolean {
  return !expected.length || sameList(actual, expected);
}
