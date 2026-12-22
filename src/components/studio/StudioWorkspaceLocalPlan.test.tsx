import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StudioDetail } from "@/lib/studio/types";
import type { StudioReviewClient } from "@/lib/studio/review";
import type { StudioPlan } from "@/lib/studio/skillPlan";
import { StudioReview } from "@/lib/studio/review";
import { ApiError } from "@/lib/api";
import { createLocalStudioPlanApp } from "../../../server/localStudioPlanApp";
import { createLocalSkillPlanClient } from "../../test/localSkillPlan";

const h = vi.hoisted(() => ({
  detail: null as StudioDetail | null,
  invalidate: vi.fn(),
  chat: vi.fn(),
}));

vi.mock("../integrations/IntegrationSourcePanel", () => ({
  IntegrationSourcePanel: ({ onLoginRequired }: { onLoginRequired?: () => void }) => <button onClick={onLoginRequired}>Source session</button>,
}));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => undefined,
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/assistantStream", () => ({ assistantChatWithFallback: (body: unknown) => h.chat(body) }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", t: (key: string) => key }) }));
vi.mock("@/lib/queries/kocmax", () => ({
  useBalance: () => ({ data: { balance: 200 } }),
  useUnreadCount: () => ({ data: 0 }),
  useAssistantChat: () => ({ isPending: false, mutateAsync: h.chat }),
  useMe: () => ({ data: { id: "creator-a" } }),
  useMissions: () => ({ data: [] }),
  useMyMissions: () => ({ data: [] }),
}));
vi.mock("@/lib/studio/queries", () => ({
  studioKeys: { detail: (id: string) => [id] },
  useStudioGrowthOverview: () => ({ data: undefined }),
  useStudioThreads: () => ({ data: { threads: [], nextPage: null }, error: null, isError: false }),
  useStudioThread: () => ({ data: h.detail, error: null, isError: false, refetch: vi.fn() }),
  useStudioCommand: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRefreshThreadTitle: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate, setQueryData: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => queryKey[1] === "brands"
    ? { data: { available: true, brands: [] } }
    : { data: { workflow: { state: "drafting" }, pendingReward: null, workItems: [{ id: "item", title: "Reel", state: "drafting", draft: { revision: 2 } }] } },
}));

import { StudioWorkspace } from "./StudioWorkspace";

const CONVERSATION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THREAD = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

beforeEach(() => {
  vi.stubEnv("PROPOSAL_SIGNING_KEY", Buffer.alloc(32, 24).toString("base64"));
  vi.stubEnv("STUDIO_THREADS", "true");
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
  vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "false");
  sessionStorage.clear();
  h.invalidate.mockReset();
  h.chat.mockReset();
  h.detail = {
    thread: {
      id: THREAD, title: "Local coffee", topic: "creation", mission_id: null,
      conversation_id: CONVERSATION, revision: 0, created_at: "2026-12-15T00:00:00.000Z",
    },
    sources: [], briefs: [], shares: [], messages: [],
  };
});

async function localRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const app = createLocalStudioPlanApp();
  const response = await app.request("/api" + path, {
    method: init.method ?? "GET",
    headers: init.headers,
    ...(init.body === undefined ? {} : { body: init.body }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { code?: string; error?: string };
    throw new ApiError(response.status, body.code ?? "error", body.error ?? response.statusText);
  }
  return response.json() as Promise<T>;
}

describe("StudioWorkspace local signed Plan Card", () => {
  it("proposes, edits, confirms and renders signed plan results in the same thread", async () => {
    const plan = createLocalSkillPlanClient(localRequest);
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan,
    };
    const view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const message = "Check my points and saved briefs, and draft a caption for the weekend.";
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: message } });
    fireEvent.keyDown(draft, { key: "Enter" });

    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    expect(draft).toHaveValue(message);
    expect(screen.getByText("3 steps")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Check your points balance" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Review your saved briefs" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Draft caption directions" })).toBeChecked();
    expect(h.invalidate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Review your saved briefs" }));
    fireEvent.click(screen.getByRole("button", { name: "Add instruction" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Additional instruction (optional)" }), { target: { value: "Keep it warm." } });
    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));

    expect(await screen.findByRole("heading", { name: "Plan completed" })).toBeVisible();
    expect(screen.getByText("2 of 2 steps")).toBeVisible();
    expect(draft).toHaveValue("");
    await waitFor(() => expect(h.invalidate).toHaveBeenCalledWith({ queryKey: [THREAD] }));
    fireEvent.click(screen.getByText("Show details"));
    expect(screen.getAllByText("Completed")).toHaveLength(2);
    expect(screen.getByText("Skipped")).toBeVisible();

    h.detail = { ...h.detail!, messages: [
      { id: "user-plan", role: "user", content: message, created_at: "2026-12-15T00:00:00.000Z" },
      { id: "assistant-plan", role: "assistant", content: "Plan answer", created_at: "2026-12-15T00:00:01.000Z", plan: {
        intent: "Check your points, then draft caption directions.",
        locale: "en",
        steps: [
          { id: "step-1", title: "Check your points balance", detail: "Reads your points", kind: "lookup", status: "completed" },
          { id: "step-2", title: "Review your saved briefs", detail: "Reads saved briefs", kind: "lookup", status: "skipped" },
          { id: "step-3", title: "Draft caption directions", detail: "Creative work", kind: "creative", status: "completed" },
        ],
      } },
    ] };
    view.rerender(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    expect(screen.getAllByRole("heading", { name: "Plan completed" })).toHaveLength(1);
    const suggestion = screen.getByRole("button", { name: "Try another angle" });
    expect(suggestion).toBeEnabled();
    expect(screen.getByRole("button", { name: "Edit as brief" })).toBeEnabled();
    fireEvent.click(suggestion);
    expect(draft).toHaveValue("Try another angle");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Completed plan" })).toBeVisible();
    expect(screen.getByText("Plan answer")).toBeVisible();
  });

  it("recovers an out-of-date plan with a fresh signed plan while preserving the message", async () => {
    const base = createLocalSkillPlanClient(localRequest);
    let proposals = 0;
    let failOnce = true;
    const plan = {
      propose: async (input: Parameters<typeof base.propose>[0]) => {
        proposals += 1;
        return base.propose(input);
      },
      run: async (input: Parameters<typeof base.run>[0]) => {
        if (failOnce) {
          failOnce = false;
          throw new ApiError(409, "PLAN_CONTEXT_CHANGED", "The conversation changed");
        }
        return base.run(input);
      },
    };
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan,
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const message = "Check my points and draft a caption for the weekend.";
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: message } });
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    expect(draft).toHaveValue(message);
    fireEvent.click(screen.getByRole("button", { name: "Add instruction" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Additional instruction (optional)" }), { target: { value: "Keep it warm." } });
    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The conversation changed, so this plan is out of date. Prepare a fresh plan.");
    expect(screen.queryByRole("button", { name: "Run 2 steps" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Check your points balance" })).toBeDisabled();
    expect(draft).toHaveValue(message);
    fireEvent.click(screen.getByRole("button", { name: "Plan again" }));

    await waitFor(() => expect(proposals).toBe(2));
    expect(await screen.findByRole("button", { name: "Run 2 steps" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Plan again" })).not.toBeInTheDocument();
    expect(draft).toHaveValue(message);
    expect(screen.getByRole("textbox", { name: "Additional instruction (optional)" })).toHaveValue("Keep it warm.");
    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));
    expect(await screen.findByRole("heading", { name: "Plan completed" })).toBeVisible();
    expect(screen.getByText("2 of 2 steps")).toBeVisible();
    expect(draft).toHaveValue("");
  });

  it("falls back to ordinary chat when the preview gate denies planning for this actor", async () => {
    const reply = vi.fn<StudioReviewClient["reply"]>(async () => ({
      answer: "Ordinary assistant reply",
      conversation_id: CONVERSATION,
      request_id: "direct-request",
      persistence: "unknown",
      citations: [],
    }));
    const runPlan = vi.fn();
    const review: StudioReviewClient = {
      request: (async () => ({})) as never,
      reply,
      plan: {
        propose: async () => { throw new ApiError(404, "plan_disabled", "Preview access is closed for this account."); },
        run: runPlan,
      },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: "Help me with a short caption." } });
    fireEvent.keyDown(draft, { key: "Enter" });

    expect(await screen.findByText("Ordinary assistant reply")).toBeVisible();
    expect(reply).toHaveBeenCalledOnce();
    expect(runPlan).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Proposed plan" })).not.toBeInTheDocument();
    expect(screen.queryByText("Could not prepare a plan. Please try again.")).not.toBeInTheDocument();
  });

  it("restores the unsent request after a reload discards an unconfirmed plan", async () => {
    const base = createLocalSkillPlanClient(localRequest);
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan: base,
    };
    const first = render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const message = "Check my points and draft a caption for the weekend.";
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: message } });
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    expect(draft).toHaveValue(message);
    first.unmount();

    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const restored = screen.getByRole("textbox", { name: "Continue the conversation" });
    expect(restored).toHaveValue(message);
    expect(screen.queryByRole("heading", { name: "Proposed plan" })).not.toBeInTheDocument();
    fireEvent.keyDown(restored, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    expect(restored).toHaveValue(message);
  });

  it.each(["PLAN_UNAVAILABLE", "PLAN_REQUEST_MISMATCH"])("offers Plan again when run fails with %s", async code => {
    const base = createLocalSkillPlanClient(localRequest);
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan: {
        propose: base.propose,
        run: async () => { throw new ApiError(409, code, code); },
      },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: "Check my points and draft a caption for the weekend." } });
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: "Plan again" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Run 2 steps" })).not.toBeInTheDocument();
    expect(draft).toHaveValue("Check my points and draft a caption for the weekend.");
  });

  it("recovers saved remaining work in the same thread and requires confirmation again", async () => {
    const originalMessage = "Check my points and missions, then draft a caption.";
    const recoveredPlan: StudioPlan = {
      schemaVersion: 1,
      token: "recovered-plan-one",
      executionRequestId: "recovered-execution-one",
      intent: "Retry the unavailable mission lookup and refresh the caption.",
      contextVersion: "review:1",
      locale: "en",
      expiresAt: "2026-12-17T08:00:00.000Z",
      steps: [
        { id: "step-1", title: "Check your missions", detail: "Reads your missions", kind: "lookup", skillId: "get_my_missions", selected: true },
        { id: "step-2", title: "Refresh the caption", detail: "Creative work", kind: "creative", selected: true },
      ],
    };
    h.detail = {
      ...h.detail!,
      messages: [
        { id: "user-one", role: "user", content: originalMessage, created_at: "2026-12-17T00:00:00.000Z" },
        { id: "assistant-one", role: "assistant", content: "Initial answer.", created_at: "2026-12-17T00:00:01.000Z", plan: {
          intent: "Check your points and missions, then draft a caption.",
          locale: "en",
          recoveryRef: "opaque-recovery-reference",
          steps: [
            { id: "step-1", title: "Check your points", detail: "Reads your points", kind: "lookup", status: "completed" },
            { id: "step-2", title: "Review saved briefs", detail: "Reads saved briefs", kind: "lookup", status: "skipped" },
            { id: "step-3", title: "Check your missions", detail: "Reads your missions", kind: "lookup", status: "unavailable" },
            { id: "step-4", title: "Draft a caption", detail: "Creative work", kind: "creative", status: "completed" },
          ],
        } },
      ],
    };
    const recover = vi.fn(async () => ({ plan: recoveredPlan, message: originalMessage, instruction: "Keep it warm." }));
    const run = vi.fn(async () => ({
      answer: "Recovered answer.",
      results: [
        { stepId: "step-1", status: "completed" as const },
        { stepId: "step-2", status: "completed" as const },
      ],
      requestId: recoveredPlan.executionRequestId,
      conversationId: CONVERSATION,
    }));
    const propose = vi.fn(async () => null);
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan: { propose, run, recover },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const receipt = screen.getByRole("region", { name: "Completed plan" });
    fireEvent.click(within(receipt).getByRole("button", { name: "Review remaining work" }));

    const recoveredHeading = await screen.findByRole("heading", { name: "Proposed plan" });
    await waitFor(() => expect(recoveredHeading).toHaveFocus());
    expect(recover).toHaveBeenCalledWith({ recoveryRef: "opaque-recovery-reference" });
    expect(propose).not.toHaveBeenCalled();
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    expect(draft).toHaveValue(originalMessage);
    expect(screen.getByRole("checkbox", { name: "Check your missions" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Refresh the caption" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Review saved briefs" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Additional instruction (optional)" })).toHaveValue("Keep it warm.");
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));
    await waitFor(() => expect(document.getElementById("skill-plan-recovered-plan-one")).toHaveFocus());
    expect(document.getElementById("skill-plan-recovered-plan-one")).toHaveTextContent("Plan completed");
    expect(run).toHaveBeenCalledWith({
      plan: recoveredPlan,
      message: originalMessage,
      requestId: "recovered-execution-one",
      selectedStepIds: ["step-1", "step-2"],
      instruction: "Keep it warm.",
      conversationId: CONVERSATION,
    });
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: [THREAD] });
    expect(draft).toHaveValue("");
  });

  it("keeps unsent drafts and does not replay the original request when recovery has no plan", async () => {
    const originalMessage = "Check my missions and draft a caption.";
    h.detail = {
      ...h.detail!,
      messages: [
        { id: "user-one", role: "user", content: originalMessage, created_at: "2026-12-17T00:00:00.000Z" },
        { id: "assistant-one", role: "assistant", content: "Initial answer.", created_at: "2026-12-17T00:00:01.000Z", plan: {
          intent: "Check missions and draft a caption.",
          locale: "en",
          recoveryRef: "opaque-recovery-reference",
          steps: [
            { id: "step-1", title: "Check missions", detail: "Reads missions", kind: "lookup", status: "unavailable" },
            { id: "step-2", title: "Draft caption", detail: "Creative work", kind: "creative", status: "completed" },
          ],
        } },
      ],
    };
    const recover = vi.fn(async () => ({ plan: null, message: originalMessage }));
    const propose = vi.fn(async () => null);
    const run = vi.fn();
    const reply = vi.fn();
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: reply as never,
      plan: { propose, run, recover },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const receipt = screen.getByRole("region", { name: "Completed plan" });
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: "Keep this unsent message" } });
    fireEvent.click(within(receipt).getByRole("button", { name: "Review remaining work" }));
    expect(screen.getByText("Send or clear your current draft before reviewing remaining steps from the previous plan.")).toBeVisible();
    expect(draft).toHaveValue("Keep this unsent message");
    expect(recover).not.toHaveBeenCalled();

    fireEvent.change(draft, { target: { value: "" } });
    fireEvent.click(within(receipt).getByRole("button", { name: "Review remaining work" }));
    expect(await screen.findByText(/No remaining planned steps are available right now/)).toBeVisible();
    expect(recover).toHaveBeenCalledOnce();
    expect(propose).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(draft).toHaveValue("");
    expect(screen.getByRole("region", { name: "Completed plan" })).toBeVisible();
  });

  it("replans a stale recovered plan through the same recovery reference", async () => {
    const originalMessage = "Check my missions and draft a caption.";
    const recoveredPlan: StudioPlan = {
      schemaVersion: 1,
      token: "recovered-plan-one",
      executionRequestId: "recovered-execution-one",
      intent: "Retry the unavailable mission lookup.",
      contextVersion: "review:1",
      locale: "en",
      expiresAt: "2026-12-17T08:00:00.000Z",
      steps: [
        { id: "step-1", title: "Check your missions", detail: "Reads your missions", kind: "lookup", skillId: "get_my_missions", selected: true },
      ],
    };
    const replacementPlan: StudioPlan = {
      ...recoveredPlan,
      token: "recovered-plan-two",
      executionRequestId: "recovered-execution-two",
    };
    h.detail = {
      ...h.detail!,
      messages: [
        { id: "user-one", role: "user", content: originalMessage, created_at: "2026-12-17T00:00:00.000Z" },
        { id: "assistant-one", role: "assistant", content: "Initial answer.", created_at: "2026-12-17T00:00:01.000Z", plan: {
          intent: "Check missions and draft a caption.",
          locale: "en",
          recoveryRef: "opaque-recovery-reference",
          steps: [
            { id: "step-1", title: "Check missions", detail: "Reads missions", kind: "lookup", status: "unavailable" },
            { id: "step-2", title: "Draft caption", detail: "Creative work", kind: "creative", status: "completed" },
          ],
        } },
      ],
    };
    const recover = vi.fn()
      .mockResolvedValueOnce({ plan: recoveredPlan, message: originalMessage, instruction: "Keep it warm." })
      .mockResolvedValueOnce({ plan: replacementPlan, message: originalMessage, instruction: "Keep it warm." });
    const propose = vi.fn(async () => null);
    const run = vi.fn(async () => { throw new ApiError(409, "PLAN_CONTEXT_CHANGED", "The conversation changed."); });
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan: { propose, run, recover },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const receipt = screen.getByRole("region", { name: "Completed plan" });
    fireEvent.click(within(receipt).getByRole("button", { name: "Review remaining work" }));
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Run 1 step" }));
    expect(await screen.findByRole("button", { name: "Plan again" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Plan again" }));

    await waitFor(() => expect(recover).toHaveBeenCalledTimes(2));
    expect(recover.mock.calls.every(call => call[0].recoveryRef === "opaque-recovery-reference")).toBe(true);
    expect(propose).not.toHaveBeenCalled();
    const replacementHeading = await screen.findByRole("heading", { name: "Proposed plan" });
    await waitFor(() => expect(replacementHeading).toHaveFocus());
    expect(screen.getByRole("textbox", { name: "Additional instruction (optional)" })).toHaveValue("Keep it warm.");
    expect(screen.getByRole("textbox", { name: "Continue the conversation" })).toHaveValue(originalMessage);
  });

  it("does not turn a no-plan continuation into a new full run", async () => {
    const request = "Check my missions and draft a caption.";
    const plan: StudioPlan = {
      schemaVersion: 1,
      token: "live-plan",
      executionRequestId: "live-execution",
      intent: "Check missions and draft a caption.",
      contextVersion: "review:1",
      locale: "en",
      expiresAt: "2026-12-17T08:00:00.000Z",
      steps: [
        { id: "step-1", title: "Check your missions", detail: "Reads your missions", kind: "lookup", skillId: "get_my_missions", selected: true },
        { id: "step-2", title: "Draft a caption", detail: "Creative work", kind: "creative", selected: true },
      ],
    };
    const propose = vi.fn()
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce(null);
    const run = vi.fn(async () => ({
      answer: "Caption without mission data.",
      results: [
        { stepId: "step-1", status: "unavailable" as const },
        { stepId: "step-2", status: "completed" as const },
      ],
      requestId: "live-execution",
      conversationId: CONVERSATION,
    }));
    const review: StudioReviewClient = {
      request: (async () => { throw new Error("Unexpected non-plan request"); }) as never,
      reply: (async () => { throw new Error("Unexpected non-plan reply"); }) as never,
      plan: { propose, run },
    };
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId={THREAD} /></StudioReview.Provider>);
    const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
    fireEvent.change(draft, { target: { value: request } });
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "Proposed plan" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Run 2 steps" }));
    expect(await screen.findByRole("heading", { name: "Plan completed" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Review remaining work" }));

    expect(await screen.findByText(/No remaining planned steps are available right now/)).toBeVisible();
    expect(propose).toHaveBeenCalledTimes(2);
    expect(propose.mock.calls[1][0].continuation).toMatchObject({
      remaining: [{ kind: "lookup", skillId: "get_my_missions", status: "unavailable" }],
    });
    expect(draft).toHaveValue("");
    expect(run).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Plan completed" })).toBeVisible();
  });
});

afterEach(() => vi.unstubAllEnvs());
