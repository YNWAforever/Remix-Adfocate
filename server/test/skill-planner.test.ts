// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildApprovedPlanConstraint,
  buildPlanMessages,
  buildPlanResults,
  buildPlanSkillRegistry,
  parsePlanContinuation,
  parsePlannerResponse,
  parseSelectedStepIds,
  parseSubmittedPlan,
} from "../lib/assistant/skillPlanner";
import {
  CREATOR_STUDIO_PLAN_SCOPE,
  createPlanningContextManifest,
} from "../../src/lib/planning/contracts";

const connectedDef = (name: string) => ({
  type: "function" as const,
  function: { name, description: "Read one connected item", parameters: { type: "object", properties: {}, additionalProperties: false } },
});
const basePlan = {
  schemaVersion: 1 as const,
  token: "signed-token",
  executionRequestId: "11111111-1111-4111-8111-111111111111",
  intent: "Check your points, then draft a caption.",
  contextVersion: "studio:test",
  locale: "en" as const,
  expiresAt: "2026-12-15T02:10:00.000Z",
  steps: [
    { id: "step-1", title: "Check points", detail: "Reads your points balance", kind: "lookup" as const, skillId: "get_my_points", selected: true },
    { id: "step-2", title: "Draft a caption", detail: "Creative work in this reply", kind: "creative" as const, selected: true },
  ],
};
const allowed = new Set(["get_my_points", "get_my_missions", "mcp__fixture__lookup"]);

describe("Skill Planner plan validation", () => {
  it("builds a read-only registry and lets a connected skill replace its builtin equivalent", () => {
    const registry = buildPlanSkillRegistry([connectedDef("mcp__fixture__list_open_missions"), connectedDef("mcp__fixture__lookup")]);
    expect(registry.skillIds.has("get_my_points")).toBe(true);
    expect(registry.skillIds.has("get_open_missions")).toBe(false);
    expect(registry.skillIds.has("mcp__fixture__list_open_missions")).toBe(true);
    expect(registry.skillIds.has("mcp__fixture__lookup")).toBe(true);
    expect(registry.skillIds.has("propose_brief")).toBe(false);
    expect(registry.skillIds.has("save_brief")).toBe(false);
    expect(registry.skillIds.has("award_points")).toBe(false);
  });

  it("parses bounded continuation metadata and excludes completed lookups from the next registry", () => {
    const continuation = parsePlanContinuation({
      completedLookupSkillIds: ["get_my_points", "get_my_points"],
      completedCreative: true,
      remaining: [{
        kind: "lookup", skillId: "mcp__fixture__lookup",
        title: "Review current angles", detail: "Connected read-only skill", status: "unavailable",
      }],
    });
    expect(continuation).toEqual({
      completedLookupSkillIds: ["get_my_points"],
      completedCreative: true,
      remaining: [{
        kind: "lookup", skillId: "mcp__fixture__lookup",
        title: "Review current angles", detail: "Connected read-only skill", status: "unavailable",
      }],
    });
    const registry = buildPlanSkillRegistry([], new Set(["get_my_points"]));
    expect(registry.skillIds.has("get_my_points")).toBe(false);
    expect(registry.skillIds.has("get_my_missions")).toBe(true);
    expect(registry.skillIds.has("propose_brief")).toBe(false);
    const connectedEquivalent = buildPlanSkillRegistry(
      [connectedDef("mcp__fixture__list_open_missions")],
      new Set(["get_open_missions"]),
    );
    expect(connectedEquivalent.skillIds.has("get_open_missions")).toBe(false);
    expect(connectedEquivalent.skillIds.has("mcp__fixture__list_open_missions")).toBe(false);
    const reverseEquivalent = buildPlanSkillRegistry(
      [connectedDef("mcp__fixture__list_open_missions")],
      new Set(["mcp__fixture__list_open_missions"]),
    );
    expect(reverseEquivalent.skillIds.has("get_open_missions")).toBe(false);
    expect(reverseEquivalent.skillIds.has("mcp__fixture__list_open_missions")).toBe(false);

    const messages = buildPlanMessages({
      message: "Check my points and review current angles.",
      locale: "en",
      context: createPlanningContextManifest({
        scope: CREATOR_STUDIO_PLAN_SCOPE, contextVersion: "studio:test",
        metadata: { title: "Coffee brief", topic: "creation", hasMission: false, sourceCount: 1, hasMemoryPreferences: false },
      }),
      history: [],
      registry: registry.capabilityRegistry,
      continuation: continuation!,
    });
    expect(messages[0].content).toContain("Continuation metadata lists work already attempted");
    expect(messages[0].content).toContain("must not be repeated");
    expect(JSON.parse(messages[1].content).continuation).toEqual(continuation);
  });

  it("restricts continuation registries to exact remaining lookup capabilities", () => {
    const connected = [
      connectedDef("mcp__fixture__list_open_missions"),
      connectedDef("mcp__fixture__lookup"),
    ];
    const remainingOnly = buildPlanSkillRegistry(
      connected,
      new Set(["get_my_points"]),
      new Set(["mcp__fixture__lookup"]),
    );
    expect([...remainingOnly.skillIds]).toEqual(["mcp__fixture__lookup"]);
    expect(remainingOnly.definitions.map(tool => tool.function.name)).toEqual(["mcp__fixture__lookup"]);

    const connectedReplacement = buildPlanSkillRegistry(
      [connectedDef("mcp__fixture__list_open_missions")],
      new Set(),
      new Set(["get_open_missions"]),
    );
    expect(connectedReplacement.skillIds.size).toBe(0);

    const skippedEquivalent = buildPlanSkillRegistry(
      [connectedDef("mcp__fixture__list_open_missions")],
      new Set(["get_open_missions"]),
      new Set(["mcp__fixture__list_open_missions"]),
    );
    expect(skippedEquivalent.skillIds.size).toBe(0);
  });

  it.each([
    ["wrong shape", "bad"],
    ["too many completed", { completedLookupSkillIds: Array(5).fill("get_my_points"), completedCreative: false, remaining: [] }],
    ["invalid completed skill", { completedLookupSkillIds: ["bad id"], completedCreative: false, remaining: [] }],
    ["invalid creative flag", { completedLookupSkillIds: [], completedCreative: "yes", remaining: [] }],
    ["too many remaining", { completedLookupSkillIds: [], completedCreative: false, remaining: Array(5).fill({ kind: "creative", title: "Draft", detail: "Work", status: "blocked" }) }],
    ["invalid status", { completedLookupSkillIds: [], completedCreative: false, remaining: [{ kind: "lookup", skillId: "get_my_points", title: "Points", detail: "Balance", status: "completed" }] }],
    ["lookup without skill", { completedLookupSkillIds: [], completedCreative: false, remaining: [{ kind: "lookup", title: "Points", detail: "Balance", status: "unavailable" }] }],
    ["creative with skill", { completedLookupSkillIds: [], completedCreative: false, remaining: [{ kind: "creative", skillId: "get_my_points", title: "Draft", detail: "Work", status: "blocked" }] }],
    ["internal tool in label", { completedLookupSkillIds: [], completedCreative: false, remaining: [{ kind: "creative", title: "Call mcp__fixture__lookup", detail: "Work", status: "blocked" }] }],
  ])("rejects malformed continuation metadata for %s", (_label, value) => {
    expect(() => parsePlanContinuation(value)).toThrow("plan_continuation_invalid");
  });

  it("builds untrusted planning messages with only metadata, recent history and skill descriptions", () => {
    const registry = buildPlanSkillRegistry();
    const messages = buildPlanMessages({
      message: "Check my points and draft a caption",
      locale: "zh-HK",
      context: createPlanningContextManifest({
        scope: CREATOR_STUDIO_PLAN_SCOPE,
        contextVersion: "studio:test",
        metadata: { title: "Coffee brief", topic: "creation", brandName: "Island Coffee", hasMission: true, sourceCount: 2, hasMemoryPreferences: true },
      }),
      history: [{ role: "user", content: "Earlier message" }, { role: "assistant", content: "Earlier answer" }],
      registry: registry.capabilityRegistry,
    });
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("untrusted data");
    expect(messages[0].content).toContain("Do not call tools");
    expect(messages[0].content).toContain("Allowed read-only skills");
    expect(messages[0].content).toContain("no extra fields");
    expect(messages[0].content).toContain("at most one creative step");
    expect(messages[0].content).toContain("Never add a lookup to fetch arguments");
    expect(messages[0].content).toContain("never substitute an unrelated skill");
    const body = JSON.parse(messages[1].content);
    expect(body.message).toBe("Check my points and draft a caption");
    expect(body.context).toEqual({ title: "Coffee brief", topic: "creation", brandName: "Island Coffee", hasMission: true, sourceCount: 2, hasMemoryPreferences: true });
    expect(body.planning).toEqual({
      manifestVersion: 1,
      capabilityRegistryVersion: 1,
      scope: "creator-studio",
    });
    expect(body.recent).toHaveLength(2);
  });

  it("parses valid fenced plans, assigns server IDs and returns no plan when explicitly not needed", () => {
    const parsed = parsePlannerResponse("```json\n" + JSON.stringify({
      needs_plan: true,
      intent: "## Check **points**, then draft a caption.",
      steps: [
        { kind: "lookup", skillId: "get_my_points", title: "Check points", detail: "Reads your points balance" },
        { kind: "creative", title: "Draft caption", detail: "Creative work in this reply" },
      ],
    }) + "\n```", allowed);
    expect(parsed).toEqual({
      status: "plan",
      intent: "Check points, then draft a caption.",
      steps: [
        { id: "step-1", title: "Check points", detail: "Reads your points balance", kind: "lookup", skillId: "get_my_points", selected: true },
        { id: "step-2", title: "Draft caption", detail: "Creative work in this reply", kind: "creative", selected: true },
      ],
    });
    expect(parsePlannerResponse('{"needs_plan":false}', allowed)).toEqual({ status: "none" });
  });

  it.each([
    ["malformed JSON", "{", "invalid_json"],
    ["missing intent", JSON.stringify({ needs_plan: true, steps: [{ kind: "creative", title: "Draft", detail: "Work" }] }), "invalid_intent"],
    ["too many steps", JSON.stringify({ needs_plan: true, intent: "Plan", steps: Array.from({ length: 5 }, () => ({ kind: "creative", title: "Draft", detail: "Work" })) }), "invalid_steps"],
    ["write tool", JSON.stringify({ needs_plan: true, intent: "Save", steps: [{ kind: "lookup", skillId: "save_brief", title: "Save brief", detail: "Writes a brief" }] }), "disallowed_skill"],
    ["proposal as lookup", JSON.stringify({ needs_plan: true, intent: "Propose", steps: [{ kind: "lookup", skillId: "propose_brief", title: "Propose brief", detail: "Draft proposal" }] }), "disallowed_skill"],
    ["unknown skill", JSON.stringify({ needs_plan: true, intent: "Unknown", steps: [{ kind: "lookup", skillId: "mcp__unknown__tool", title: "Read", detail: "Connected" }] }), "disallowed_skill"],
    ["creative with skill", JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", skillId: "get_my_points", title: "Draft", detail: "Work" }] }), "creative_has_skill"],
    ["duplicate creative", JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", title: "Draft", detail: "Work" }, { kind: "creative", title: "Draft again", detail: "More work" }] }), "duplicate_creative"],
    ["creative before lookup", JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", title: "Draft", detail: "Work" }, { kind: "lookup", skillId: "get_my_points", title: "Points", detail: "Read balance" }] }), "creative_not_last"],
    ["internal tool name", JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", title: "Call **get_my_points**", detail: "Work" }] }), "invalid_label"],
    ["overlong title", JSON.stringify({ needs_plan: true, intent: "Draft", steps: [{ kind: "creative", title: "x".repeat(121), detail: "Work" }] }), "invalid_label"],
  ])("rejects %s without inventing a plan step", (_label, content, reason) => {
    expect(parsePlannerResponse(content, allowed)).toEqual({ status: "invalid", reason });
  });

  it("rejects duplicate lookup steps and duplicate step IDs on submitted plans", () => {
    const duplicate = parsePlannerResponse(JSON.stringify({
      needs_plan: true, intent: "Check twice",
      steps: [
        { kind: "lookup", skillId: "get_my_points", title: "Points", detail: "Read balance" },
        { kind: "lookup", skillId: "get_my_points", title: "Points again", detail: "Read balance" },
      ],
    }), allowed);
    expect(duplicate).toEqual({ status: "invalid", reason: "duplicate_skill" });
    expect(parseSubmittedPlan({ ...basePlan, steps: [basePlan.steps[0], { ...basePlan.steps[1], id: "step-1" }] })).toBeNull();
    expect(parseSubmittedPlan({ ...basePlan, executionRequestId: "" })).toBeNull();
    expect(parseSubmittedPlan(JSON.parse(JSON.stringify(basePlan)))).toEqual(basePlan);
  });

  it("normalizes selected step IDs against the signed plan", () => {
    expect(parseSelectedStepIds(basePlan, [])).toEqual({ code: "PLAN_SELECTION_EMPTY" });
    expect(parseSelectedStepIds(basePlan, ["get_my_points"])).toEqual({ code: "PLAN_SELECTION_INVALID" });
    expect(parseSelectedStepIds(basePlan, ["step-2", "step-2", "step-1"])).toEqual({ selectedStepIds: ["step-1", "step-2"] });
  });

  it("builds an approved constraint that excludes an unavailable selected skill", () => {
    const plan = parseSubmittedPlan(JSON.parse(JSON.stringify(basePlan)))!;
    const constraint = buildApprovedPlanConstraint(
      { ...plan, steps: [{ ...plan.steps[0], skillId: "mcp__fixture__missing" }, plan.steps[1]] },
      ["step-1", "step-2"],
      new Set(["get_my_points"]),
      "Keep it warm.",
    );
    expect(constraint.unavailableSkillIds).toEqual(["mcp__fixture__missing"]);
    expect(constraint.selectedSteps).toHaveLength(2);
    expect(constraint.instruction).toBe("Keep it warm.");
  });

  it("maps completed, unavailable, skipped and blocked step outcomes without inventing results", () => {
    const plan = { ...basePlan, steps: [...basePlan.steps, { id: "step-3", title: "Connected trends", detail: "Connected skill", kind: "lookup" as const, skillId: "mcp__fixture__missing", selected: true }] };
    const results = buildPlanResults(plan, ["step-1", "step-2", "step-3"], new Set(["get_my_points"]), {
      answer: "Points checked and caption drafted.",
      toolsUsed: ["get_my_points"],
    });
    expect(results).toEqual([
      { stepId: "step-1", status: "completed" },
      { stepId: "step-2", status: "completed" },
      { stepId: "step-3", status: "unavailable", note: "This skill is no longer available." },
    ]);
    const skipped = buildPlanResults(plan, ["step-2"], new Set(["get_my_points"]), { answer: "Draft" });
    expect(skipped.map(result => result.status)).toEqual(["skipped", "completed", "skipped"]);
    const failed = buildPlanResults(plan, ["step-1"], new Set(["get_my_points"]), {
      answer: "The lookup failed.", toolsUsed: ["get_my_points"], toolFailures: ["get_my_points"],
    });
    expect(failed[0]).toMatchObject({ stepId: "step-1", status: "unavailable" });
    const denied = buildPlanResults(plan, ["step-1", "step-2"], new Set(["get_my_points"]), {
      answer: "This request needs your review.", limitations: ["tool_request_denied"],
    });
    expect(denied.slice(0, 2).map(result => result.status)).toEqual(["blocked", "blocked"]);
  });
});
