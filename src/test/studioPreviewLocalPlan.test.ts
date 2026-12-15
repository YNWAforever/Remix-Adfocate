import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalStudioPlanApp } from "../../server/localStudioPlanApp";

vi.mock("../lib/supabase", () => ({ supabase: { auth: {} } }));

const KEY = Buffer.alloc(32, 23).toString("base64");

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  document.body.innerHTML = "";
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_STUDIO_FIXTURE", "true");
  vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
  vi.stubEnv("STUDIO_THREADS", "true");
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
  vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "false");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function install(role = "creator") {
  sessionStorage.setItem("kocmax-local-preview-role", role);
  const localApp = createLocalStudioPlanApp();
  const serverFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, "http://127.0.0.1");
    return localApp.request(url.pathname + url.search, {
      method: init?.method ?? "GET",
      headers: init?.headers,
      ...(init?.body === undefined ? {} : { body: init.body }),
    });
  });
  vi.stubGlobal("fetch", serverFetch);
  const { installStudioPreview } = await import("./studioPreview");
  const controls = await installStudioPreview();
  controls(vi.fn(async () => undefined), vi.fn(async () => undefined));
  const { createLocalSkillPlanClient } = await import("./localSkillPlan");
  const roleSelect = document.querySelector<HTMLSelectElement>('select[aria-label="示例角色"]')!;
  const scenarioSelect = document.querySelector<HTMLSelectElement>('select[aria-label="示例資料狀態"]')!;
  return { planClient: createLocalSkillPlanClient(), makePlanClient: () => createLocalSkillPlanClient(), serverFetch, roleSelect, scenarioSelect };
}

async function createThread() {
  const response = await window.fetch("/api/studio/commands", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "create_thread",
      requestId: crypto.randomUUID(),
      payload: { brandId: null, topic: "creation", title: "Local coffee", initialPrompt: "Weekend café" },
    }),
  });
  expect(response.status).toBe(200);
  return (await response.json()).result as { id: string; conversation_id: string };
}

async function threadDetail(id: string) {
  const response = await window.fetch(`/api/studio/threads/${id}`);
  expect(response.status).toBe(200);
  return await response.json() as { messages: Array<{ id: string; role: string; content: string; tools?: string[] }> };
}

describe("local Studio preview signed Plan Card wiring", () => {
  it("runs propose and confirm through the signed local harness and saves one same-thread turn", async () => {
    const { planClient, makePlanClient } = await install();
    const thread = await createThread();
    const message = "Check my points and saved briefs, and draft a caption for the weekend.";
    const plan = await planClient.propose({
      message, locale: "en", threadId: thread.id, conversationId: thread.conversation_id, contextVersion: "review:ignored",
    });
    expect(plan).toBeTruthy();
    expect(plan!.steps.map(step => [step.kind, step.skillId])).toEqual([
      ["lookup", "get_my_points"], ["lookup", "get_my_saved_briefs"], ["creative", undefined],
    ]);
    expect(plan!.contextVersion).toMatch(/^studio:/);

    const simple = await planClient.propose({
      message: "Write three caption ideas.", locale: "en", threadId: thread.id, conversationId: thread.conversation_id, contextVersion: "review:ignored",
    });
    expect(simple).toBeNull();

    const requestId = plan!.executionRequestId;
    const result = await planClient.run({
      plan: plan!, message, requestId, selectedStepIds: ["step-1", "step-3"],
      instruction: "Keep it warm and practical.", conversationId: thread.conversation_id,
    });
    expect(result.results).toEqual([
      { stepId: "step-1", status: "completed" },
      { stepId: "step-2", status: "skipped" },
      { stepId: "step-3", status: "completed" },
    ]);
    expect(result.answer).toContain("Local example points balance: 200 points.");
    expect(result.answer).toContain("Applied your instruction: Keep it warm and practical.");
    expect(result.answer).toContain("Suggested directions:");

    const saved = await threadDetail(thread.id);
    expect(saved.messages.at(-2)).toMatchObject({ role: "user", content: message });
    expect(saved.messages.at(-1)).toMatchObject({ role: "assistant", content: result.answer, tools: ["get_my_points"] });
    const messageCount = saved.messages.length;

    await expect(planClient.run({
      plan: plan!, message, requestId, selectedStepIds: ["step-1", "step-3"],
      instruction: "Make it urgent instead.", conversationId: thread.conversation_id,
    })).rejects.toMatchObject({ status: 409, code: "PLAN_REQUEST_MISMATCH" });
    await expect(planClient.run({
      plan: plan!, message, requestId, selectedStepIds: ["step-3"],
      instruction: "Keep it warm and practical.", conversationId: thread.conversation_id,
    })).rejects.toMatchObject({ status: 409, code: "PLAN_REQUEST_MISMATCH" });

    const replay = await planClient.run({
      plan: plan!, message, requestId, selectedStepIds: ["step-1", "step-3"],
      instruction: "Keep it warm and practical.", conversationId: thread.conversation_id,
    });
    expect(replay).toEqual(result);

    const freshClient = makePlanClient();
    const serverReplay = await freshClient.run({
      plan: plan!, message, requestId, selectedStepIds: ["step-1", "step-3"],
      instruction: "Keep it warm and practical.", conversationId: thread.conversation_id,
    });
    expect(serverReplay).toEqual(result);
    expect(serverReplay.results).toEqual(result.results);
    expect((await threadDetail(thread.id)).messages).toHaveLength(messageCount);
  });

  it("keeps ownership and login-required fixture guards in front of the local signed harness", async () => {
    const { planClient, roleSelect, scenarioSelect } = await install();
    const thread = await createThread();
    const input = {
      message: "Check my points and draft a caption.", locale: "en" as const,
      threadId: thread.id, conversationId: thread.conversation_id, contextVersion: "review:ignored",
    };
    await expect(planClient.propose(input)).resolves.toBeTruthy();

    roleSelect.value = "same_workspace_creator";
    await roleSelect.onchange!.call(roleSelect, new Event("change"));
    await expect(planClient.propose(input)).rejects.toMatchObject({ status: 403, code: "STUDIO_OWNER_REQUIRED" });

    roleSelect.value = "creator";
    await roleSelect.onchange!.call(roleSelect, new Event("change"));
    scenarioSelect.value = "studio_command_login_required";
    await scenarioSelect.onchange!.call(scenarioSelect, new Event("change"));
    await expect(planClient.propose(input)).rejects.toMatchObject({ status: 401, code: "LOCAL_STUDIO_COMMAND_LOGIN_REQUIRED" });

    scenarioSelect.value = "normal";
    await scenarioSelect.onchange!.call(scenarioSelect, new Event("change"));
    await expect(planClient.propose(input)).resolves.toBeTruthy();
  });
});
