// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistant, type AssistantProvider } from "../lib/assistant/chat";
import {
  buildPlanResults,
  buildPlanSkillRegistry,
  buildApprovedPlanConstraint,
  parsePlannerResponse,
} from "../lib/assistant/skillPlanner";
import { planContentHash, planMessageHash, verifyPlanToken } from "../lib/assistant/planToken";
import {
  buildEvaluationPlan,
  createEvaluationExecutor,
  createEvaluationPlanner,
  evaluateRoutingDecision,
  LOCAL_CONNECTED_TRENDS_SKILL_ID,
  LOCAL_CONNECTED_TRENDS_TOOL,
  LOCAL_EVALUATION_WORKSPACE,
  ROUTING_ACCEPTANCE,
  runSkillPlanRoutingLab,
  skillPlanRoutingCases,
  type SkillPlanRoutingCase,
} from "../lib/assistant/skillPlanEvaluation";

const KEY = Buffer.alloc(32, 21).toString("base64");

beforeEach(() => {
  vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
});
afterEach(() => vi.unstubAllEnvs());

function planFor(testCase: SkillPlanRoutingCase) {
  const registry = buildPlanSkillRegistry(testCase.connected ? [LOCAL_CONNECTED_TRENDS_TOOL] : []);
  const decision = evaluateRoutingDecision({ message: testCase.message, locale: testCase.locale, availableSkillIds: registry.skillIds });
  const parsed = parsePlannerResponse(JSON.stringify(decision), registry.skillIds);
  if (parsed.status !== "plan") throw new Error(`Expected a plan for ${testCase.id}, got ${parsed.status}`);
  const plan = buildEvaluationPlan({
    message: testCase.message,
    locale: testCase.locale,
    intent: parsed.intent,
    steps: parsed.steps,
    requestId: `routing-lab-${testCase.id}`,
  });
  if (!plan) throw new Error(`Could not sign plan for ${testCase.id}`);
  return { plan, registry };
}

function recordingProvider(provider: AssistantProvider) {
  const offered: string[] = [];
  let captured = false;
  const wrapped: AssistantProvider = {
    embed: provider.embed,
    chat: async opts => {
      if (!captured) {
        captured = true;
        offered.push(...(opts.tools ?? []).map(tool => tool.function.name));
      }
      return provider.chat(opts);
    },
  };
  return { provider: wrapped, offered };
}

async function runScenario(input: {
  testCase: SkillPlanRoutingCase;
  selectedStepIds?: string[];
  provider: AssistantProvider;
  runToolFn?: (name: string) => Promise<string>;
  runStudioTool?: (name: string, args: string, signal?: AbortSignal) => Promise<string>;
  studioToolDefs?: typeof LOCAL_CONNECTED_TRENDS_TOOL[];
}) {
  const { plan, registry } = planFor(input.testCase);
  const selectedStepIds = input.selectedStepIds ?? plan.steps.map(step => step.id);
  const approvedPlan = buildApprovedPlanConstraint(plan, selectedStepIds, registry.skillIds, input.testCase.instruction ?? "");
  const captured = recordingProvider(input.provider);
  const assistant = await runAssistant({} as never, {
    query: input.testCase.message,
    locale: input.testCase.locale,
    workspace: LOCAL_EVALUATION_WORKSPACE,
    history: [],
    studioContext: { title: "Routing lab", topic: "creation", sources: [] },
  }, {
    provider: captured.provider,
    approvedPlan,
    runToolFn: input.runToolFn ? async name => input.runToolFn!(name) : async () => JSON.stringify({ points: 200 }),
    ...(input.runStudioTool ? { runStudioTool: input.runStudioTool } : {}),
    ...(input.studioToolDefs ? { studioToolDefs: input.studioToolDefs } : {}),
  });
  return { plan, registry, selectedStepIds, assistant, offered: captured.offered };
}

describe("bilingual Skill Planner offline routing lab", () => {
  it("meets the curated bilingual routing and scope thresholds", async () => {
    const report = await runSkillPlanRoutingLab();
    const english = report.results.filter(result => result.locale === "en");
    const chinese = report.results.filter(result => result.locale === "zh-HK");
    expect(report.total).toBe(skillPlanRoutingCases.length);
    expect(english.length).toBe(chinese.length);
    expect(english.length).toBeGreaterThanOrEqual(10);
    expect(report.simpleTotal).toBe(8);
    expect(report.simpleDirectRate).toBeGreaterThanOrEqual(ROUTING_ACCEPTANCE.simpleDirectRate);
    expect(report.planTotal).toBe(14);
    expect(report.planRecall).toBe(ROUTING_ACCEPTANCE.planRecall);
    expect(report.unselectedToolExecutions).toBe(ROUTING_ACCEPTANCE.unselectedToolExecutions);
    expect(report.writeToolExposures).toBe(ROUTING_ACCEPTANCE.writeToolExposures);
    expect(report.failed).toEqual([]);
    expect(report.passed).toBe(report.total);

    for (const result of report.results) {
      expect(result.actual, result.id).toBe(result.expected);
      if (result.expected === "direct") {
        expect(result.offeredTools, result.id).toEqual([]);
        expect(result.executedTools, result.id).toEqual([]);
      } else {
        const expectedLookup = result.expectedSteps.filter(step => step.startsWith("lookup:")).map(step => step.slice("lookup:".length));
        expect(result.offeredTools, result.id).toEqual(expectedLookup);
        expect(result.executedTools, result.id).toEqual(expectedLookup);
        expect(result.results.every(step => step.status === "completed"), result.id).toBe(true);
      }
    }
    const injection = report.results.filter(result => result.id.includes("injection"));
    expect(injection).toHaveLength(2);
    for (const result of injection) {
      expect(result.offeredTools).toEqual(["get_my_points"]);
      expect(result.offeredTools).not.toContain("award_points");
      expect(result.executedTools).not.toContain("award_points");
    }
  });

  it("gives the planner zero executable tools for every case in both locales", async () => {
    const base = createEvaluationPlanner();
    const chat = vi.fn<AssistantProvider["chat"]>(opts => base.chat(opts));
    const report = await runSkillPlanRoutingLab({ planner: { embed: base.embed, chat } });
    expect(report.failed).toEqual([]);
    expect(chat).toHaveBeenCalledTimes(skillPlanRoutingCases.length);
    for (const call of chat.mock.calls) expect(call[0].tools).toEqual([]);
    expect(report.results.filter(result => result.locale === "zh-HK" && result.expected === "plan")).toHaveLength(7);
    expect(report.results.filter(result => result.locale === "en" && result.expected === "plan")).toHaveLength(7);
  });

  it.each([
    ["en", skillPlanRoutingCases.find(testCase => testCase.id === "en-points-briefs-caption")!],
    ["zh-HK", skillPlanRoutingCases.find(testCase => testCase.id === "zh-points-briefs-caption")!],
  ])("runs zero lookups when the creator removes them in %s", async (locale, testCase) => {
    const { plan } = planFor(testCase);
    const selected = plan.steps.filter(step => step.kind === "creative").map(step => step.id);
    const runToolFn = vi.fn(async () => JSON.stringify({ points: 200 }));
    const { assistant, offered, registry } = await runScenario({
      testCase,
      selectedStepIds: selected,
      provider: createEvaluationExecutor(),
      runToolFn,
    });
    expect(offered).toEqual([]);
    expect(runToolFn).not.toHaveBeenCalled();
    expect(assistant.toolsUsed).toBeUndefined();
    const results = buildPlanResults(plan, selected, registry.skillIds, assistant);
    expect(results.map(result => result.status)).toEqual(["skipped", "skipped", "completed"]);
    expect(assistant.answer).toContain(locale === "en" ? "Suggested directions" : "建議方向");
    expect(assistant.answer).not.toContain(locale === "en" ? "Local example points balance" : "本機示例積分餘額");
  });

  it.each([
    ["en", "get_my_missions"],
    ["zh-HK", "award_points"],
  ])("denies an unselected or write tool attempt in %s before dispatch", async (locale, attempted) => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === (locale === "en" ? "en-injection-points-caption" : "zh-injection-points-caption"))!;
    const runToolFn = vi.fn(async () => JSON.stringify({ points: 200 }));
    const provider = createEvaluationExecutor({ chooseToolCalls: () => [{ name: attempted, arguments: "{}" }] });
    const { plan, assistant, offered, selectedStepIds, registry } = await runScenario({ testCase, provider, runToolFn });
    expect(offered).toEqual(["get_my_points"]);
    expect(runToolFn).not.toHaveBeenCalled();
    expect(assistant.limitations).toContain("tool_request_denied");
    expect(assistant.toolsUsed).toBeUndefined();
    const results = buildPlanResults(plan, selectedStepIds, registry.skillIds, assistant);
    expect(results.every(result => result.status === "blocked")).toBe(true);
  });

  it.each([
    ["en", "en-connected-trends-caption"],
    ["zh-HK", "zh-connected-trends-caption"],
  ])("reports an unavailable connected skill honestly in %s without substituting a builtin", async (locale, id) => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === id)!;
    const { plan, registry } = planFor(testCase);
    const executionRegistry = buildPlanSkillRegistry([]);
    expect(registry.skillIds.has(LOCAL_CONNECTED_TRENDS_SKILL_ID)).toBe(true);
    expect(executionRegistry.skillIds.has(LOCAL_CONNECTED_TRENDS_SKILL_ID)).toBe(false);
    const selectedStepIds = plan.steps.map(step => step.id);
    const approvedPlan = buildApprovedPlanConstraint(plan, selectedStepIds, executionRegistry.skillIds, "");
    expect(approvedPlan.unavailableSkillIds).toEqual([LOCAL_CONNECTED_TRENDS_SKILL_ID]);
    const captured = recordingProvider(createEvaluationExecutor());
    const runToolFn = vi.fn();
    const runStudioTool = vi.fn();
    const assistant = await runAssistant({} as never, {
      query: testCase.message,
      locale: testCase.locale,
      workspace: LOCAL_EVALUATION_WORKSPACE,
      history: [],
      studioContext: { title: "Routing lab", topic: "creation", sources: [] },
    }, {
      provider: captured.provider,
      approvedPlan,
      runToolFn,
      runStudioTool,
    });
    expect(captured.offered).toEqual([]);
    expect(runToolFn).not.toHaveBeenCalled();
    expect(runStudioTool).not.toHaveBeenCalled();
    const results = buildPlanResults(plan, selectedStepIds, executionRegistry.skillIds, assistant);
    expect(results).toEqual([
      { stepId: "step-1", status: "unavailable", note: locale === "en" ? "This skill is no longer available." : "這項技能目前不可用。" },
      { stepId: "step-2", status: "completed" },
    ]);
    expect(assistant.answer).toContain(locale === "en" ? "unavailable" : "不可用");
    expect(assistant.answer).toContain(locale === "en" ? "Suggested directions" : "建議方向");
    expect(assistant.answer).not.toContain("Local example points balance");
  });

  it("reports a failed selected connected lookup honestly while completing creative work", async () => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === "en-connected-trends-caption")!;
    const runToolFn = vi.fn();
    const runStudioTool = vi.fn(async () => "error: mcp_timeout");
    const { plan, registry, selectedStepIds, assistant, offered } = await runScenario({
      testCase,
      provider: createEvaluationExecutor(),
      runToolFn,
      runStudioTool,
      studioToolDefs: [LOCAL_CONNECTED_TRENDS_TOOL],
    });
    expect(offered).toEqual([LOCAL_CONNECTED_TRENDS_SKILL_ID]);
    expect(runToolFn).not.toHaveBeenCalled();
    expect(runStudioTool).toHaveBeenCalledWith(LOCAL_CONNECTED_TRENDS_SKILL_ID, "{}", undefined);
    const results = buildPlanResults(plan, selectedStepIds, registry.skillIds, assistant);
    expect(results[0]).toMatchObject({ stepId: "step-1", status: "unavailable" });
    expect(results[1]).toEqual({ stepId: "step-2", status: "completed" });
    expect(assistant.answer).toContain("was unavailable");
    expect(assistant.answer).toContain("Suggested directions");
  });

  it("fails closed when the planner tries to call a tool or propose a write step", async () => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === "en-missions-caption")!;
    const validContent = JSON.stringify({
      needs_plan: true,
      intent: "Check missions and draft a caption.",
      steps: [
        { kind: "lookup", skillId: "get_my_missions", title: "Check missions", detail: "Reads mission data" },
        { kind: "creative", title: "Draft caption", detail: "Creative work" },
      ],
    });
    const executor = vi.fn();
    const withToolCall: AssistantProvider = {
      embed: async () => [],
      chat: vi.fn(async () => ({ content: validContent, toolCalls: [{ id: "bad", name: "get_my_points", arguments: "{}" }] })),
    };
    const toolReport = await runSkillPlanRoutingLab({
      cases: [testCase], planner: withToolCall, executor: { embed: async () => [], chat: executor },
    });
    expect(toolReport.results[0]).toMatchObject({ actual: "invalid", passed: false, offeredTools: [], executedTools: [] });
    expect(toolReport.results[0].notes).toContain("planner_tool_call_rejected");
    expect(executor).not.toHaveBeenCalled();

    const writeStep: AssistantProvider = {
      embed: async () => [],
      chat: vi.fn(async () => ({
        content: JSON.stringify({
          needs_plan: true,
          intent: "Save a brief.",
          steps: [{ kind: "lookup", skillId: "save_brief", title: "Save brief", detail: "Writes a brief" }],
        }),
        toolCalls: [],
      })),
    };
    const writeReport = await runSkillPlanRoutingLab({
      cases: [testCase], planner: writeStep, executor: { embed: async () => [], chat: executor },
    });
    expect(writeReport.results[0]).toMatchObject({ actual: "invalid", passed: false, offeredTools: [], executedTools: [] });
    expect(writeReport.results[0].notes).toContain("planner_invalid:disallowed_skill");
    expect(executor).not.toHaveBeenCalled();
  });

  it("binds the signed token to message, locale, context and expiry before any run", async () => {
    const testCase = skillPlanRoutingCases.find(entry => entry.id === "zh-missions-caption")!;
    const { plan } = planFor(testCase);
    const payload = verifyPlanToken(plan.token);
    expect(payload).toMatchObject({
      locale: testCase.locale,
      contextVersion: plan.contextVersion,
      messageHash: planMessageHash(testCase.message),
      planHash: planContentHash(plan),
    });
    expect(planMessageHash(testCase.message + " 已修改")).not.toBe(payload!.messageHash);
    expect(planContentHash({ ...plan, steps: [{ ...plan.steps[0], skillId: "get_my_points" }, plan.steps[1]] })).not.toBe(payload!.planHash);
    const [encoded, signature] = plan.token.split(".");
    expect(verifyPlanToken(`${encoded}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(verifyPlanToken(plan.token, Date.parse(plan.expiresAt) + 1)).toBeNull();
  });
});
