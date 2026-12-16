import { describe, expect, it } from "vitest";
import {
  PLAN_RECOVERY_TTL_MS,
  buildStoredPlanReceipt,
  buildStoredPlanRecovery,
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
const recoveryPlan = {
  intent: "Check your points and saved briefs, then draft a caption.",
  locale: "en" as const,
  steps: [
    { id: "step-1", title: "Check your points", detail: "Reads your balance", kind: "lookup" as const, skillId: "get_my_points", selected: true },
    { id: "step-2", title: "Review saved briefs", detail: "Reads saved briefs", kind: "lookup" as const, skillId: "get_my_saved_briefs", selected: true },
    { id: "step-3", title: "Draft a caption", detail: "Creative work", kind: "creative" as const, selected: true },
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

  it("mints an opaque private recovery record only when lookup work remains", () => {
    const now = Date.parse("2026-12-17T03:00:00.000Z");
    const recovery = buildStoredPlanRecovery({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "blocked", note: "Stopped." },
        { stepId: "step-3", status: "completed" },
      ],
      creatorId: "creator-1",
      workspaceId: "workspace-1",
      threadId: "thread-1",
      conversationId: "conversation-1",
      originalRequestId: "request-1",
      contextVersion: "studio:context-1",
      now,
      reference: "recovery-1",
    });
    expect(recovery).toEqual({
      version: 1,
      ref: "recovery-1",
      creatorId: "creator-1",
      workspaceId: "workspace-1",
      threadId: "thread-1",
      conversationId: "conversation-1",
      originalRequestId: "request-1",
      contextVersion: "studio:context-1",
      locale: "en",
      expiresAt: new Date(now + PLAN_RECOVERY_TTL_MS).toISOString(),
      lookupSkills: [
        { stepId: "step-1", skillId: "get_my_points" },
        { stepId: "step-2", skillId: "get_my_saved_briefs" },
      ],
    });
    expect(buildStoredPlanRecovery({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "unavailable" },
        { stepId: "step-3", status: "completed" },
      ],
      creatorId: "creator-1", workspaceId: "workspace-1", threadId: "thread-1",
      conversationId: "conversation-1", originalRequestId: "request-1",
      contextVersion: "studio:context-1", now, reference: "recovery-2",
    })).toBeDefined();
    expect(buildStoredPlanRecovery({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "completed" },
        { stepId: "step-3", status: "blocked" },
      ],
      creatorId: "creator-1", workspaceId: "workspace-1", threadId: "thread-1",
      conversationId: "conversation-1", originalRequestId: "request-1",
      contextVersion: "studio:context-1", now, reference: "recovery-3",
    })).toBeUndefined();
    expect(buildStoredPlanRecovery({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "skipped" },
        { stepId: "step-3", status: "blocked" },
      ],
      creatorId: "creator-1", workspaceId: "workspace-1", threadId: "thread-1",
      conversationId: "conversation-1", originalRequestId: "request-1",
      contextVersion: "studio:context-1", now, reference: "recovery-4",
    })).toBeUndefined();
  });

  it("projects only an opaque reference for eligible unexpired receipts", () => {
    const now = Date.parse("2026-12-17T03:00:00.000Z");
    const stored = buildStoredPlanReceipt({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "blocked", note: "Stopped." },
        { stepId: "step-3", status: "completed" },
      ],
      recovery: buildStoredPlanRecovery({
        plan: recoveryPlan,
        planResults: [
          { stepId: "step-1", status: "completed" },
          { stepId: "step-2", status: "blocked", note: "Stopped." },
          { stepId: "step-3", status: "completed" },
        ],
        creatorId: "creator-1", workspaceId: "workspace-1", threadId: "thread-1",
        conversationId: "conversation-1", originalRequestId: "request-1",
        contextVersion: "studio:context-1", now, reference: "recovery-1",
      }),
    });
    const parsed = parseStoredPlanReceipt(stored);
    expect(parsed).toBeDefined();
    const visible = toStudioPlanReceipt(parsed!, { now });
    expect(visible.recoveryRef).toBe("recovery-1");
    expect(JSON.stringify(visible)).not.toContain("get_my_points");
    expect(JSON.stringify(visible)).not.toContain("request-1");
    expect(JSON.stringify(visible)).not.toContain("conversation-1");
    expect(JSON.stringify(visible)).not.toContain("studio:context-1");
    expect(toStudioPlanReceipt(parsed!, { now: now + PLAN_RECOVERY_TTL_MS }).recoveryRef).toBeUndefined();
    expect(toStudioPlanReceipt(parsed!, { now: now + PLAN_RECOVERY_TTL_MS + 1 }).recoveryRef).toBeUndefined();
  });

  it("keeps a bounded creator instruction only in private recovery metadata", () => {
    const now = Date.parse("2026-12-17T03:00:00.000Z");
    const recovery = buildStoredPlanRecovery({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "unavailable" },
        { stepId: "step-3", status: "completed" },
      ],
      creatorId: "creator-1", workspaceId: "workspace-1", threadId: "thread-1",
      conversationId: "conversation-1", originalRequestId: "request-1",
      contextVersion: "studio:context-1", reference: "recovery-with-instruction",
      instruction: "  Keep it warm and practical.\u0000  ", now,
    });
    expect(recovery?.instruction).toBe("Keep it warm and practical.");
    const stored = buildStoredPlanReceipt({
      plan: recoveryPlan,
      planResults: [{ stepId: "step-1", status: "completed" }, { stepId: "step-2", status: "unavailable" }, { stepId: "step-3", status: "completed" }],
      recovery,
    });
    const parsed = parseStoredPlanReceipt(stored);
    expect(parsed?.recovery?.instruction).toBe("Keep it warm and practical.");
    const visible = toStudioPlanReceipt(parsed!, { now });
    expect(visible.recoveryRef).toBe("recovery-with-instruction");
    expect(JSON.stringify(visible)).not.toContain("Keep it warm");
    for (const instruction of [12, "x".repeat(301)]) {
      const malformed = parseStoredPlanReceipt({
        ...stored,
        recovery: { ...recovery, instruction },
      });
      expect(malformed?.recovery).toBeUndefined();
      expect(toStudioPlanReceipt(malformed!, { now }).recoveryRef).toBeUndefined();
    }
  });

  it("keeps malformed or mismatched private recovery metadata out of visible receipts", () => {
    const base = buildStoredPlanReceipt({
      plan: recoveryPlan,
      planResults: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "unavailable" },
        { stepId: "step-3", status: "completed" },
      ],
    });
    for (const recovery of [
      { version: 2, ref: "recovery-1" },
      { version: 1, ref: "recovery-1", lookupSkills: [{ stepId: "other", skillId: "get_my_points" }] },
      { version: 1, ref: "recovery-1", lookupSkills: [{ stepId: "step-1", skillId: "" }] },
    ]) {
      const parsed = parseStoredPlanReceipt({ ...base, recovery_ref: "recovery-1", recovery });
      expect(parsed).toBeDefined();
      expect(toStudioPlanReceipt(parsed!, { now: Date.parse("2026-12-17T03:00:00.000Z") }).recoveryRef).toBeUndefined();
    }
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
