import { describe, expect, it } from "vitest";
import {
  completedPlanCount,
  formatPlanChecklist,
  planInstruction,
  selectedPlanSteps,
  type StudioPlan,
  type StudioPlanReceipt,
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

  it.each([
    ["en", "Check and draft.", "Completed", "Unavailable", "Skipped", "Blocked"],
    ["zh-HK", "查看資料，然後草擬文案。", "已完成", "不可用", "已略過", "未執行"],
  ] as const)("formats a user-facing checklist in %s without internal skill IDs", (locale, intent, ...statuses) => {
    const receipt: StudioPlanReceipt = {
      intent,
      locale,
      steps: [
        { id: "step-1", title: "Check", detail: "Reads source", kind: "lookup", status: "completed" },
        { id: "step-2", title: "Review", detail: "Reads another source", kind: "lookup", status: "unavailable", note: "No result" },
        { id: "step-3", title: "Draft", detail: "Creative work", kind: "creative", status: "skipped" },
        { id: "step-4", title: "Blocked", detail: "Stopped by a limit", kind: "creative", status: "blocked" },
      ],
    };
    const checklist = formatPlanChecklist(receipt);
    expect(checklist).toContain(intent);
    statuses.forEach((status, index) => expect(checklist).toContain(`${index + 1}. [${status}]`));
    expect(checklist).toContain("No result");
    expect(checklist).not.toMatch(/mcp__|get_my_|skillId/i);
  });
});
