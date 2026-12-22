import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import type { StudioPlan } from "@/lib/studio/skillPlan";
import { createStudioSkillPlanClient, type StudioSkillPlanRequest } from "./skillPlanClient";

const plan: StudioPlan = {
  schemaVersion: 1,
  token: "signed-plan",
  executionRequestId: "plan-execution-id",
  intent: "Check points and draft.",
  contextVersion: "studio:server-version",
  locale: "en",
  expiresAt: "2026-12-16T10:10:00.000Z",
  steps: [
    { id: "step-1", title: "Check points", detail: "Reads points", kind: "lookup", skillId: "get_my_points", selected: true },
    { id: "step-2", title: "Draft", detail: "Creative work", kind: "creative", selected: true },
  ],
};

describe("preview signed-plan client", () => {
  it("reads the server context version before proposing and never sends local-harness headers", async () => {
    const request = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async (path) => {
      if (path === "/studio/threads/thread%201/context-version") return { context_version: "studio:server-version" };
      if (path === "/assistant/plans/propose") return { plan };
      throw new Error("unexpected path");
    });
    const client = createStudioSkillPlanClient({
      request: request as StudioSkillPlanRequest,
      newRequestId: () => "client-request-id",
    });
    const result = await client.propose({
      message: "Check points and draft.",
      locale: "en",
      threadId: "thread 1",
      conversationId: "conversation-id",
      contextVersion: "caller-value-is-ignored",
    });
    expect(result).toEqual(plan);
    expect(request.mock.calls.map(call => call[0])).toEqual([
      "/studio/threads/thread%201/context-version",
      "/assistant/plans/propose",
    ]);
    expect(request.mock.calls[0][1]?.headers).toBeUndefined();
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
      message: "Check points and draft.",
      locale: "en",
      conversation_id: "conversation-id",
      client_request_id: "client-request-id",
      context_version: "studio:server-version",
    });
  });

  it("returns null when the server decides no plan is needed", async () => {
    const request = vi.fn(async (path: string): Promise<unknown> =>
      path.endsWith("/context-version") ? { context_version: "studio:server-version" } : { plan: null });
    const client = createStudioSkillPlanClient({ request: request as StudioSkillPlanRequest });
    await expect(client.propose({
      message: "Give me three hooks.",
      locale: "en",
      threadId: "thread",
      conversationId: "conversation",
      contextVersion: "ignored",
    })).resolves.toBeNull();
  });

  it("recovers saved remaining work with only the opaque reference", async () => {
    const request = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async path => {
      if (path === "/assistant/plans/recover") return { plan, message: "Original request", instruction: "Keep it warm." };
      throw new Error("unexpected path");
    });
    const client = createStudioSkillPlanClient({ request: request as StudioSkillPlanRequest });
    const result = await client.recover!({ recoveryRef: "opaque-recovery-ref" });
    expect(result).toEqual({ plan, message: "Original request", instruction: "Keep it warm." });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toBe("/assistant/plans/recover");
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ recovery_ref: "opaque-recovery-ref" });
  });

  it("keeps a no-plan recovery result explicit and rejects malformed recovery plans", async () => {
    const none = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async () => ({
      plan: null,
      message: "Original request",
    }));
    const client = createStudioSkillPlanClient({ request: none as StudioSkillPlanRequest });
    await expect(client.recover!({ recoveryRef: "opaque-recovery-ref" }))
      .resolves.toEqual({ plan: null, message: "Original request" });

    const invalid = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async () => ({
      plan: { ...plan, executionRequestId: "" },
      message: "Original request",
    }));
    const broken = createStudioSkillPlanClient({ request: invalid as StudioSkillPlanRequest });
    await expect(broken.recover!({ recoveryRef: "opaque-recovery-ref" })).rejects.toThrow("plan_response_invalid");

    const badInstruction = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async () => ({
      plan, message: "Original request", instruction: 12,
    }));
    const malformed = createStudioSkillPlanClient({ request: badInstruction as StudioSkillPlanRequest });
    await expect(malformed.recover!({ recoveryRef: "opaque-recovery-ref" })).rejects.toThrow("plan_response_invalid");
  });

  it("forwards continuation hints when a completed plan is reviewed for remaining work", async () => {
    const request = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async path =>
      path.endsWith("/context-version") ? { context_version: "studio:server-version" } : { plan });
    const client = createStudioSkillPlanClient({
      request: request as StudioSkillPlanRequest,
      newRequestId: () => "continuation-request-id",
    });
    const continuation = {
      completedLookupSkillIds: ["get_my_missions"],
      completedCreative: true,
      remaining: [{
        kind: "lookup" as const, skillId: "mcp__trends__angles",
        title: "Review current content trends", detail: "Connected skill", status: "unavailable" as const,
      }],
    };
    await client.propose({
      message: "Check my missions and trends, then draft a caption.",
      locale: "en",
      threadId: "thread",
      conversationId: "conversation-id",
      contextVersion: "ignored",
      continuation,
    });
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
      client_request_id: "continuation-request-id",
      conversation_id: "conversation-id",
      context_version: "studio:server-version",
      continuation,
    });
  });

  it("runs an approved plan once, caches the exact retry and rejects changed selections", async () => {
    const request = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>(async () => ({
      answer: "Done.",
      plan_results: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "completed" },
      ],
      request_id: "plan-execution-id",
      conversation_id: "conversation-id",
    }));
    const client = createStudioSkillPlanClient({ request: request as StudioSkillPlanRequest });
    const input = {
      plan,
      message: "Check points and draft.",
      requestId: "plan-execution-id",
      selectedStepIds: ["step-1", "step-2"],
      instruction: "",
      conversationId: "conversation-id",
    };
    const first = await client.run(input);
    const replay = await client.run(input);
    expect(first).toEqual(replay);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe("/assistant/chat");
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
      message: "Check points and draft.",
      conversation_id: "conversation-id",
      client_request_id: "plan-execution-id",
      plan,
      selected_step_ids: ["step-1", "step-2"],
    });
    await expect(client.run({ ...input, selectedStepIds: ["step-2"] }))
      .rejects.toMatchObject({ code: "PLAN_REQUEST_MISMATCH" });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("propagates plan_disabled so the workspace can fall back to ordinary chat", async () => {
    const request = vi.fn(async (path: string): Promise<unknown> => {
      if (path.endsWith("/context-version")) return { context_version: "studio:server-version" };
      throw new ApiError(404, "plan_disabled", "Planning is not enabled for this account.");
    });
    const client = createStudioSkillPlanClient({ request: request as StudioSkillPlanRequest });
    await expect(client.propose({
      message: "Check points and draft.",
      locale: "en",
      threadId: "thread",
      conversationId: "conversation",
      contextVersion: "ignored",
    })).rejects.toMatchObject({ status: 404, code: "plan_disabled" });
  });
});
