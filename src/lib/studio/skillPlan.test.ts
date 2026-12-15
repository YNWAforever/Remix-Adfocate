import { describe, expect, it } from "vitest";
import {
  completedPlanCount,
  planInstruction,
  selectedPlanSteps,
  type StudioPlan,
} from "./skillPlan";

const plan: StudioPlan = {
  schemaVersion: 1,
  token: "review-plan-demo",
  executionRequestId: "review-run-demo",
  intent: "Check and draft.",
  contextVersion: "review:1",
  locale: "en",
  expiresAt: "2026-12-15T07:00:00Z",
  steps: [
    { id: "read", title: "Read", detail: "Lookup", kind: "lookup", skillId: "lookup", selected: true },
    { id: "draft", title: "Draft", detail: "Creative", kind: "creative", selected: true },
  ],
};

describe("Studio skill plan helpers", () => {
  it("selects only known steps and keeps the plan order", () => {
    expect(selectedPlanSteps(plan, ["draft", "unknown", "draft"]).map(step => step.id)).toEqual(["draft"]);
    expect(selectedPlanSteps(plan, [])).toEqual([]);
  });

  it("sanitizes creator instructions without changing the plan", () => {
    expect(planInstruction("  keep\u0000 it warm  ")).toBe("keep it warm");
    expect(planInstruction("a".repeat(500))).toHaveLength(300);
    expect(plan.steps.every(step => step.selected)).toBe(true);
  });

  it("counts completed results against attempted steps", () => {
    expect(completedPlanCount([
      { stepId: "read", status: "completed" },
      { stepId: "trend", status: "unavailable" },
      { stepId: "draft", status: "skipped" },
    ])).toEqual({ completed: 1, attempted: 2 });
  });
});
