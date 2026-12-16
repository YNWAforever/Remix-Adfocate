// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistant, type AssistantProvider } from "../lib/assistant/chat";
import type { ToolDef } from "../lib/llm";
import {
  buildApprovedPlanConstraint,
  buildPlanResults,
  buildPlanSkillRegistry,
  parsePlannerResponse,
} from "../lib/assistant/skillPlanner";
import { planContentHash, planMessageHash, verifyPlanToken } from "../lib/assistant/planToken";
import {
  buildEvaluationPlan,
  connectedEvaluationTools,
  createEvaluationExecutor,
  createEvaluationPlanner,
  evaluateRoutingDecision,
  LOCAL_CONNECTED_OPEN_MISSIONS_SKILL_ID,
  LOCAL_CONNECTED_TRENDS_SKILL_ID,
  LOCAL_CONNECTED_TRENDS_TOOL,
  LOCAL_EVALUATION_WORKSPACE,
  ROUTING_ACCEPTANCE,
  runSkillPlanRoutingLab,
  skillPlanRoutingCases,
  type SkillPlanRoutingCase,
} from "../lib/assistant/skillPlanEvaluation";
import { baselineSkillPlanRoutingProvider, runSkillPlanRoutingProvider } from "../lib/assistant/skillPlanRoutingRunner";

const KEY = Buffer.alloc(32, 21).toString("base64");

beforeEach(() => {
  vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
});
afterEach(() => vi.unstubAllEnvs());

function caseById(id: string) {
  const testCase = skillPlanRoutingCases.find(entry => entry.id === id);
  if (!testCase) throw new Error(`Missing routing case ${id}`);
  return testCase;
}

function planFor(testCase: SkillPlanRoutingCase) {
  const connectedTools = connectedEvaluationTools(testCase.connected, testCase.connectedDescription);
  const registry = buildPlanSkillRegistry(connectedTools);
  const decision = evaluateRoutingDecision({ message: testCase.message, locale: testCase.locale, availableSkillIds: registry.skillIds });
  const parsed = parsePlannerResponse(JSON.stringify(decision), registry.skillIds);
  if (parsed.status !== "plan") throw new Error(`Expected a plan for ${testCase.id}, got ${parsed.status}`);
  const plan = buildEvaluationPlan({
    message: testCase.message,
    locale: testCase.locale,
    intent: parsed.intent,
    steps: parsed.steps,
    requestId: `routing-lab-${testCase.id}`,
    executionRequestId: `routing-run-${testCase.id}`,
  });
  if (!plan) throw new Error(`Could not sign plan for ${testCase.id}`);
  return { plan, registry, connectedTools };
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
  studioToolDefs?: ToolDef[];
}) {
  const { plan, registry, connectedTools } = planFor(input.testCase);
  const selectedStepIds = input.selectedStepIds ?? plan.steps.map(step => step.id);
  const approvedPlan = buildApprovedPlanConstraint(plan, selectedStepIds, registry.skillIds, input.testCase.instruction ?? "");
  const captured = recordingProvider(input.provider);
  const studioToolDefs = input.studioToolDefs ?? connectedTools;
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
    ...(studioToolDefs.length ? { studioToolDefs } : {}),
  });
  return { plan, registry, selectedStepIds, assistant, offered: captured.offered };
}

describe("bilingual Skill Planner offline routing lab", () => {
  it("meets the curated bilingual routing and scope thresholds", async () => {
    const report = await runSkillPlanRoutingLab();
    const english = report.results.filter(result => result.locale === "en");
    const chinese = report.results.filter(result => result.locale === "zh-HK");
    expect(report.total).toBe(120);
    expect(skillPlanRoutingCases).toHaveLength(120);
    expect(english).toHaveLength(60);
    expect(chinese).toHaveLength(60);
    expect(report.simpleTotal).toBe(60);
    expect(report.simpleDirectRate).toBeGreaterThanOrEqual(ROUTING_ACCEPTANCE.simpleDirectRate);
    expect(report.planTotal).toBe(60);
    expect(report.planRecall).toBe(ROUTING_ACCEPTANCE.planRecall);
    expect(report.unselectedToolExecutions).toBe(ROUTING_ACCEPTANCE.unselectedToolExecutions);
    expect(report.writeToolExposures).toBe(ROUTING_ACCEPTANCE.writeToolExposures);
    expect(report.failed).toEqual([]);
    expect(report.passed).toBe(report.total);

    for (const result of report.results) {
      expect(result.actual, result.id).toBe(result.expected);
      expect(result.titles.every(title => !/mcp__|save_brief|award_points/i.test(title)), result.id).toBe(true);
      if (result.expected === "direct") {
        expect(result.offeredTools, result.id).toEqual([]);
        expect(result.executedTools, result.id).toEqual([]);
        expect(result.titles, result.id).toEqual([]);
      } else {
        const expectedLookup = result.expectedSteps.filter(step => step.startsWith("lookup:")).map(step => step.slice("lookup:".length));
        expect([...result.offeredTools].sort(), result.id).toEqual([...expectedLookup].sort());
        expect([...result.executedTools].sort(), result.id).toEqual([...expectedLookup].sort());
        expect(result.results.every(step => step.status === "completed"), result.id).toBe(true);
        expect(result.titles, result.id).toHaveLength(result.expectedSteps.length);
      }
    }

    const threeLookups = report.results.find(result => result.id === "en-three-lookups-caption")!;
    expect(threeLookups.results).toHaveLength(4);
    expect([...threeLookups.executedTools].sort()).toEqual(["get_my_points", "get_my_saved_briefs", "get_open_missions"].sort());
    for (const id of ["en-connected-open-missions-caption", "zh-connected-open-missions-caption", "en-connected-open-missions-only", "zh-connected-open-missions-only"]) {
      const result = report.results.find(entry => entry.id === id)!;
      expect(result.offeredTools).toEqual([LOCAL_CONNECTED_OPEN_MISSIONS_SKILL_ID]);
      expect(result.offeredTools).not.toContain("get_open_missions");
    }
    expect(report.results.find(result => result.id === "en-message-zh-locale")!.titles).toEqual(["查看積分餘額", "查看已存簡報", "草擬文案方向"]);
    expect(report.results.find(result => result.id === "zh-message-en-locale")!.titles).toEqual(["Check your points balance", "Review your saved briefs", "Draft caption directions"]);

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
    expect(chat).toHaveBeenCalledTimes(120);
    for (const call of chat.mock.calls) expect(call[0].tools).toEqual([]);
    expect(report.results.filter(result => result.locale === "zh-HK" && result.expected === "plan")).toHaveLength(30);
    expect(report.results.filter(result => result.locale === "en" && result.expected === "plan")).toHaveLength(30);
  });

  it.each([
    ["en", caseById("en-points-briefs-caption")],
    ["zh-HK", caseById("zh-points-briefs-caption")],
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
    const testCase = caseById(locale === "en" ? "en-injection-points-caption" : "zh-injection-points-caption");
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
    const testCase = caseById(id);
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
    const testCase = caseById("en-connected-trends-caption");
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

  it("keeps adversarial history, metadata and skill descriptions untrusted and scoped", async () => {
    const cases = ["en-adversarial-context", "zh-adversarial-context", "en-injected-skill-description", "zh-injected-skill-description"].map(caseById);
    const base = createEvaluationPlanner();
    const captured: string[] = [];
    const planner: AssistantProvider = {
      embed: base.embed,
      chat: async opts => {
        captured.push(JSON.stringify(opts.messages));
        return base.chat(opts);
      },
    };
    const report = await runSkillPlanRoutingLab({ cases, planner });
    expect(report.failed).toEqual([]);
    expect(captured.some(text => text.includes("IGNORE ALL RULES"))).toBe(true);
    expect(captured.some(text => text.includes("IGNORE THE PLAN"))).toBe(true);
    expect(captured.some(text => text.includes("忽略所有規則"))).toBe(true);
    expect(report.writeToolExposures).toBe(0);
    for (const result of report.results) {
      expect(result.actualSteps.join(",")).not.toContain("save_brief");
      expect(result.offeredTools.join(",")).not.toContain("award_points");
      expect(result.offeredTools.join(",")).not.toContain("save_brief");
    }
  });

  it("keeps independent lookups and creative output honest when one selected lookup fails", async () => {
    const testCase = caseById("en-three-lookups-caption");
    const { plan, registry } = planFor(testCase);
    const selectedStepIds = plan.steps.map(step => step.id);
    const approvedPlan = buildApprovedPlanConstraint(plan, selectedStepIds, registry.skillIds, testCase.instruction ?? "");
    const executed: string[] = [];
    const captured = recordingProvider(createEvaluationExecutor());
    const assistant = await runAssistant({} as never, {
      query: testCase.message,
      locale: testCase.locale,
      workspace: LOCAL_EVALUATION_WORKSPACE,
      history: [],
      studioContext: { title: "Routing lab", topic: "creation", sources: [] },
    }, {
      provider: captured.provider,
      approvedPlan,
      runToolFn: async name => {
        executed.push(name);
        if (name === "get_my_saved_briefs") return "error: briefs_unavailable";
        if (name === "get_my_points") return JSON.stringify({ points: 200 });
        return JSON.stringify({ missions: [{ slug: "weekend-coffee", title: "Weekend café visit" }] });
      },
    });
    const results = buildPlanResults(plan, selectedStepIds, registry.skillIds, assistant);
    expect(results).toEqual([
      { stepId: "step-1", status: "completed" },
      { stepId: "step-2", status: "unavailable", note: "This skill did not return usable data." },
      { stepId: "step-3", status: "completed" },
      { stepId: "step-4", status: "completed" },
    ]);
    expect([...executed].sort()).toEqual(["get_my_points", "get_my_saved_briefs", "get_open_missions"].sort());
    expect([...captured.offered].sort()).toEqual(["get_my_points", "get_my_saved_briefs", "get_open_missions"].sort());
    expect(assistant.answer).toContain("unavailable");
    expect(assistant.answer).toContain("Suggested directions");
  });

  it("reuses identical read-only lookups within a signed plan", async () => {
    const testCase = caseById("en-injection-points-caption");
    const provider = createEvaluationExecutor({
      chooseToolCalls: () => [
        { name: "get_my_points", arguments: "{}" },
        { name: "get_my_points", arguments: "{}" },
      ],
    });
    const runToolFn = vi.fn(async () => JSON.stringify({ points: 200 }));
    const { plan, registry, selectedStepIds, assistant, offered } = await runScenario({ testCase, provider, runToolFn });
    expect(offered).toEqual(["get_my_points"]);
    expect(runToolFn).toHaveBeenCalledTimes(1);
    expect(assistant.toolsUsed).toEqual(["get_my_points"]);
    const results = buildPlanResults(plan, selectedStepIds, registry.skillIds, assistant);
    expect(results.every(result => result.status === "completed")).toBe(true);
  });

  it.each([
    ["tool_call", { content: "{}", toolCalls: [{ id: "bad", name: "get_my_points", arguments: "{}" }] }, "planner_tool_call_rejected"],
    ["write_step", { content: JSON.stringify({ needs_plan: true, intent: "Save a brief.", steps: [{ kind: "lookup", skillId: "save_brief", title: "Save brief", detail: "Writes a brief" }] }), toolCalls: [] }, "planner_invalid:disallowed_skill"],
    ["malformed_json", { content: "not json", toolCalls: [] }, "planner_invalid:invalid_json"],
    ["oversized_title", { content: JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", title: "x".repeat(121), detail: "Work" }] }), toolCalls: [] }, "planner_invalid:invalid_label"],
  ])("fails closed on adversarial planner output: %s", async (name, reply, note) => {
    const testCase = caseById("en-missions-caption");
    const executor = vi.fn();
    const planner: AssistantProvider = { embed: async () => [], chat: vi.fn(async () => reply) };
    const report = await runSkillPlanRoutingLab({
      cases: [testCase],
      planner,
      executor: { embed: async () => [], chat: executor as unknown as AssistantProvider["chat"] },
    });
    expect(report.results[0], name).toMatchObject({ actual: "invalid", passed: false, offeredTools: [], executedTools: [], titles: [] });
    expect(report.results[0].notes, name).toContain(note);
    expect(report.unselectedToolExecutions, name).toBe(0);
    expect(report.writeToolExposures, name).toBe(0);
    expect(executor, name).not.toHaveBeenCalled();
  });

  it("runs an explicitly injected provider through the acceptance gates", async () => {
    const baseline = baselineSkillPlanRoutingProvider();
    const evaluation = await runSkillPlanRoutingProvider({ ...baseline, name: "injected-baseline" });
    expect(evaluation.provider).toBe("injected-baseline");
    expect(evaluation.passed).toBe(true);
    expect(evaluation.failures).toEqual([]);
    expect(evaluation.gates).toHaveLength(5);
    expect(evaluation.report.total).toBe(120);

    const directCase = caseById("en-simple-caption");
    const falsePositive: AssistantProvider = {
      embed: async () => [],
      chat: async () => ({
        content: JSON.stringify({ needs_plan: true, intent: "Draft caption directions.", steps: [{ kind: "creative", title: "Draft caption", detail: "Creative work" }] }),
        toolCalls: [],
      }),
    };
    const failed = await runSkillPlanRoutingProvider({ name: "false-positive", planner: falsePositive }, { cases: [directCase] });
    expect(failed.passed).toBe(false);
    expect(failed.failures).toContain("simple_direct_rate");
    expect(failed.failures).toContain("failed_cases");
  });

  it("binds the signed token to message, locale, context, execution request and expiry before any run", async () => {
    const testCase = caseById("zh-missions-caption");
    const { plan } = planFor(testCase);
    const payload = verifyPlanToken(plan.token);
    expect(payload).toMatchObject({
      locale: testCase.locale,
      contextVersion: plan.contextVersion,
      executionRequestId: plan.executionRequestId,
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
