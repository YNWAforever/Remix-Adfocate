import { describe, expect, it } from "vitest";
import {
  buildStoredPlanReceipt,
  parseStoredPlanReceipt,
  parseStoredPlanResultFields,
  toStudioPlanReceipt,
} from "./planReceipt";

const plan = {
  intent: "Check your points, then draft a caption.",
  locale: "en" as const,
  steps: [
    { id: "step-1", title: "Check your points", detail: "Reads your balance", kind: "lookup" as const, skillId: "get_my_points", selected: true },
    { id: "step-2", title: "Draft a caption", detail: "Creative work", kind: "creative" as const, selected: true },
  ],
};

describe("stored Studio plan receipts", () => {
  it("round-trips only the public step summary and bounded outcome metadata", () => {
    const stored = buildStoredPlanReceipt({
      plan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "blocked", note: "Stopped by the turn limit." },
      ],
      toolsUsed: ["get_my_points", "get_my_points"],
      limitations: ["tool_request_denied"],
    });
    expect(stored.plan.steps[0]).not.toHaveProperty("skillId");
    expect(stored.tools_used).toEqual(["get_my_points"]);
    const parsed = parseStoredPlanReceipt({ confirmed: true, ...stored });
    expect(parsed).toBeDefined();
    expect(toStudioPlanReceipt(parsed!)).toEqual({
      intent: plan.intent,
      locale: "en",
      steps: [
        { ...stored.plan.steps[0], status: "completed" },
        { ...stored.plan.steps[1], status: "blocked", note: "Stopped by the turn limit." },
      ],
    });
  });

  it("keeps replay result fields readable without a stored plan summary", () => {
    expect(parseStoredPlanResultFields({
      plan_results: [{ stepId: "step-1", status: "completed" }],
      tools_used: ["get_my_points"],
    })).toEqual({
      planResults: [{ stepId: "step-1", status: "completed" }],
      toolsUsed: ["get_my_points"],
      limitations: undefined,
    });
    expect(parseStoredPlanReceipt({
      plan_results: [{ stepId: "step-1", status: "completed" }],
    })).toBeUndefined();
  });

  it.each([
    { plan: { ...plan, intent: "x".repeat(241) }, plan_results: [{ stepId: "step-1", status: "completed" }, { stepId: "step-2", status: "completed" }] },
    { plan: { ...plan, steps: [{ ...plan.steps[0], id: "same" }, { ...plan.steps[1], id: "same" }] }, plan_results: [{ stepId: "same", status: "completed" }] },
    { plan, plan_results: [{ stepId: "step-1", status: "invented" }, { stepId: "step-2", status: "completed" }] },
    { plan, plan_results: [{ stepId: "step-1", status: "completed" }] },
    { plan, plan_results: [{ stepId: "step-1", status: "completed" }, { stepId: "other", status: "completed" }] },
  ])("rejects malformed or mismatched persisted receipts", value => {
    expect(parseStoredPlanReceipt(value)).toBeUndefined();
  });
});
