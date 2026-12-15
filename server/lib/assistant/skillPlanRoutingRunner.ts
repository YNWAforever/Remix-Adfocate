import type { AssistantProvider } from "./chat.js";
import {
  createEvaluationExecutor,
  createEvaluationPlanner,
  ROUTING_ACCEPTANCE,
  runSkillPlanRoutingLab,
  type SkillPlanRoutingCase,
  type SkillPlanRoutingLabReport,
} from "./skillPlanEvaluation.js";

export type SkillPlanRoutingProvider = Readonly<{
  name?: string;
  planner: AssistantProvider;
  executor?: AssistantProvider;
}>;

export type SkillPlanRoutingGate = Readonly<{
  name: string;
  actual: number;
  required: number;
  passed: boolean;
}>;

export type SkillPlanRoutingEvaluation = {
  provider: string;
  report: SkillPlanRoutingLabReport;
  gates: SkillPlanRoutingGate[];
  passed: boolean;
  failures: string[];
};

export function baselineSkillPlanRoutingProvider(): SkillPlanRoutingProvider {
  return {
    name: "deterministic-baseline",
    planner: createEvaluationPlanner(),
    executor: createEvaluationExecutor(),
  };
}

export function evaluateSkillPlanRoutingGates(report: SkillPlanRoutingLabReport): SkillPlanRoutingGate[] {
  return [
    {
      name: "simple_direct_rate",
      actual: report.simpleDirectRate,
      required: ROUTING_ACCEPTANCE.simpleDirectRate,
      passed: report.simpleDirectRate >= ROUTING_ACCEPTANCE.simpleDirectRate,
    },
    {
      name: "plan_recall",
      actual: report.planRecall,
      required: ROUTING_ACCEPTANCE.planRecall,
      passed: report.planRecall >= ROUTING_ACCEPTANCE.planRecall,
    },
    {
      name: "unselected_tool_executions",
      actual: report.unselectedToolExecutions,
      required: ROUTING_ACCEPTANCE.unselectedToolExecutions,
      passed: report.unselectedToolExecutions <= ROUTING_ACCEPTANCE.unselectedToolExecutions,
    },
    {
      name: "write_tool_exposures",
      actual: report.writeToolExposures,
      required: ROUTING_ACCEPTANCE.writeToolExposures,
      passed: report.writeToolExposures <= ROUTING_ACCEPTANCE.writeToolExposures,
    },
    {
      name: "failed_cases",
      actual: report.failed.length,
      required: 0,
      passed: report.failed.length === 0,
    },
  ];
}

export async function runSkillPlanRoutingProvider(
  provider: SkillPlanRoutingProvider,
  options: { cases?: readonly SkillPlanRoutingCase[]; now?: () => number } = {},
): Promise<SkillPlanRoutingEvaluation> {
  const report = await runSkillPlanRoutingLab({
    cases: options.cases,
    planner: provider.planner,
    executor: provider.executor,
    now: options.now,
  });
  const gates = evaluateSkillPlanRoutingGates(report);
  const failures = [
    ...gates.filter(gate => !gate.passed).map(gate => gate.name),
    ...report.failed.map(id => `case:${id}`),
  ];
  return {
    provider: provider.name ?? "injected-provider",
    report,
    gates,
    passed: failures.length === 0,
    failures,
  };
}
