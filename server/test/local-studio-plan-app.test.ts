// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalStudioPlanApp } from "../localStudioPlanApp";
import { verifyPlanToken } from "../lib/assistant/planToken";
import { createEvaluationExecutor, createEvaluationPlanner, LOCAL_EVALUATION_CREATOR, LOCAL_EVALUATION_WORKSPACE } from "../lib/assistant/skillPlanEvaluation";
import type { AssistantProvider } from "../lib/assistant/chat";
import { isLocalStudioPlanRequest } from "../localStudioPlanMiddleware";

const KEY = Buffer.alloc(32, 22).toString("base64");
const CONVERSATION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROPOSE_REQUEST = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MESSAGE = "Check my points and saved briefs, and draft a caption for the weekend.";

beforeEach(() => {
  vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
  vi.stubEnv("STUDIO_THREADS", "true");
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
  vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "false");
});
afterEach(() => vi.unstubAllEnvs());

function jsonRequest(app: ReturnType<typeof createLocalStudioPlanApp>, path: string, method: string, body?: unknown) {
  return app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function contextVersion(app: ReturnType<typeof createLocalStudioPlanApp>) {
  const response = await jsonRequest(app, `/assistant/plans/context?conversation_id=${CONVERSATION}`, "GET");
  expect(response.status).toBe(200);
  const body = await response.json() as { context_version: string; thread_id: string };
  expect(body.context_version).toMatch(/^studio:[a-f0-9]{64}$/);
  expect(body.thread_id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
  return body.context_version;
}

describe("local signed Skill Planner harness", () => {
  it("forwards only the local plan, confirmation and context-version routes", () => {
    expect(isLocalStudioPlanRequest("/api/assistant/plans/propose")).toBe(true);
    expect(isLocalStudioPlanRequest("/api/assistant/chat")).toBe(true);
    expect(isLocalStudioPlanRequest("/api/assistant/chat/stream?local=1")).toBe(true);
    expect(isLocalStudioPlanRequest("/api/studio/threads/11111111-1111-4111-8111-111111111111/context-version")).toBe(true);
    expect(isLocalStudioPlanRequest("/api/studio/threads/11111111-1111-4111-8111-111111111111/context-version?refresh=1")).toBe(true);
    expect(isLocalStudioPlanRequest("/api/studio/commands")).toBe(false);
    expect(isLocalStudioPlanRequest("/api/studio/threads/11111111-1111-4111-8111-111111111111")).toBe(false);
    expect(isLocalStudioPlanRequest("/api/assistant/chat-other")).toBe(false);
  });

  it("serves the Studio context-version route without exposing local context", async () => {
    const app = createLocalStudioPlanApp();
    const fixtureThread = crypto.randomUUID();
    const response = await app.request(`/api/studio/threads/${fixtureThread}/context-version`, {
      headers: { "X-Local-Plan-Conversation": CONVERSATION },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json() as { thread_id: string; context_version: string };
    expect(body.thread_id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(body.context_version).toMatch(/^studio:[a-f0-9]{64}$/);
    expect(JSON.stringify(body)).not.toContain("LOCAL EXAMPLE ONLY");
    expect((await app.request("/api/studio/threads/not-a-uuid/context-version", {
      headers: { "X-Local-Plan-Conversation": CONVERSATION },
    })).status).toBe(404);
  });

  it("proposes a signed plan and confirms it through the real assistant route with mock providers", async () => {
    const basePlanner = createEvaluationPlanner();
    const plannerChat = vi.fn<AssistantProvider["chat"]>(opts => basePlanner.chat(opts));
    const baseExecutor = createEvaluationExecutor();
    const executorChat = vi.fn<AssistantProvider["chat"]>(opts => baseExecutor.chat(opts));
    const app = createLocalStudioPlanApp({
      planner: { embed: basePlanner.embed, chat: plannerChat },
      executor: { embed: baseExecutor.embed, chat: executorChat },
    });
    const version = await contextVersion(app);
    const proposed = await jsonRequest(app, "/assistant/plans/propose", "POST", {
      message: MESSAGE,
      locale: "en",
      conversation_id: CONVERSATION,
      client_request_id: PROPOSE_REQUEST,
      context_version: version,
    });
    expect(proposed.status).toBe(200);
    const { plan } = await proposed.json() as { plan: Record<string, unknown> };
    expect(plan).toMatchObject({ schemaVersion: 1, contextVersion: version, locale: "en" });
    expect((plan.steps as Array<{ kind: string; skillId?: string }>).map(step => [step.kind, step.skillId])).toEqual([
      ["lookup", "get_my_points"], ["lookup", "get_my_saved_briefs"], ["creative", undefined],
    ]);
    const payload = verifyPlanToken(String(plan.token));
    expect(payload).toMatchObject({
      creatorId: LOCAL_EVALUATION_CREATOR,
      workspaceId: LOCAL_EVALUATION_WORKSPACE,
      conversationId: CONVERSATION,
      contextVersion: version,
      locale: "en",
    });
    expect(plannerChat).toHaveBeenCalledOnce();
    expect(plannerChat.mock.calls[0][0].tools).toEqual([]);

    const confirmation = {
      message: MESSAGE,
      locale: "en",
      conversation_id: CONVERSATION,
      client_request_id: String(plan.executionRequestId),
      plan,
      selected_step_ids: ["step-1", "step-2", "step-3"],
      instruction: "Keep it warm and practical.",
    };
    const confirmed = await jsonRequest(app, "/assistant/chat", "POST", confirmation);
    expect(confirmed.status).toBe(200);
    const body = await confirmed.json() as Record<string, unknown>;
    expect(body).toMatchObject({
      persistence: "saved",
      tools_used: ["get_my_points", "get_my_saved_briefs"],
      plan_results: [
        { stepId: "step-1", status: "completed" },
        { stepId: "step-2", status: "completed" },
        { stepId: "step-3", status: "completed" },
      ],
    });
    expect(String(body.answer)).toContain("Local example points balance: 200 points.");
    expect(String(body.answer)).toContain("Saved brief review complete: 2 local example briefs.");
    expect(String(body.answer)).toContain("Applied your instruction: Keep it warm and practical.");
    expect(String(body.answer)).toContain("Suggested directions:");
    expect(executorChat).toHaveBeenCalledTimes(2);
    expect(executorChat.mock.calls[0][0].tools?.map(tool => tool.function.name)).toEqual(["get_my_points", "get_my_saved_briefs"]);

    const replay = await jsonRequest(app, "/assistant/chat", "POST", confirmation);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ answer: body.answer, request_id: String(plan.executionRequestId), persistence: "saved" });
    expect(executorChat).toHaveBeenCalledTimes(2);
    expect(plannerChat).toHaveBeenCalledOnce();
  });

  it("runs creative-only selections with zero tools and skips simple requests", async () => {
    const baseExecutor = createEvaluationExecutor();
    const executorChat = vi.fn<AssistantProvider["chat"]>(opts => baseExecutor.chat(opts));
    const app = createLocalStudioPlanApp({ executor: { embed: baseExecutor.embed, chat: executorChat } });
    const version = await contextVersion(app);
    const simple = await jsonRequest(app, "/assistant/plans/propose", "POST", {
      message: "Write three caption ideas.",
      locale: "en",
      conversation_id: CONVERSATION,
      client_request_id: PROPOSE_REQUEST,
      context_version: version,
    });
    expect(simple.status).toBe(200);
    expect(await simple.json()).toEqual({ plan: null });
    expect(executorChat).not.toHaveBeenCalled();

    const proposed = await jsonRequest(app, "/assistant/plans/propose", "POST", {
      message: "Check my points and draft a caption for the weekend.",
      locale: "zh-HK",
      conversation_id: CONVERSATION,
      client_request_id: PROPOSE_REQUEST,
      context_version: version,
    });
    expect(proposed.status).toBe(200);
    const { plan } = await proposed.json() as { plan: Record<string, unknown> };
    const steps = plan.steps as Array<{ id: string; kind: string }>;
    const creativeId = steps.find(step => step.kind === "creative")!.id;
    const confirmed = await jsonRequest(app, "/assistant/chat", "POST", {
      message: "Check my points and draft a caption for the weekend.",
      locale: "zh-HK",
      conversation_id: CONVERSATION,
      client_request_id: String(plan.executionRequestId),
      plan,
      selected_step_ids: [creativeId],
      instruction: "",
    });
    expect(confirmed.status).toBe(200);
    const body = await confirmed.json() as Record<string, unknown>;
    expect(executorChat).toHaveBeenCalledOnce();
    expect(executorChat.mock.calls[0][0].tools).toEqual([]);
    expect(body.tools_used).toBeUndefined();
    expect(body.plan_results).toEqual([
      { stepId: "step-1", status: "skipped" },
      { stepId: "step-2", status: "completed" },
    ]);
    expect(String(body.answer)).toContain("建議方向");
  });

  it("rejects invalid conversation IDs and stale proposal context without calling a provider", async () => {
    const basePlanner = createEvaluationPlanner();
    const plannerChat = vi.fn<AssistantProvider["chat"]>(opts => basePlanner.chat(opts));
    const app = createLocalStudioPlanApp({ planner: { embed: basePlanner.embed, chat: plannerChat } });
    expect((await jsonRequest(app, "/assistant/plans/context?conversation_id=bad", "GET")).status).toBe(400);
    const stale = await jsonRequest(app, "/assistant/plans/propose", "POST", {
      message: MESSAGE,
      locale: "en",
      conversation_id: CONVERSATION,
      client_request_id: PROPOSE_REQUEST,
      context_version: "studio:stale",
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "PLAN_CONTEXT_CHANGED" });
    expect(plannerChat).not.toHaveBeenCalled();
  });
});
