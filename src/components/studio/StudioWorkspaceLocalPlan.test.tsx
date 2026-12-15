import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StudioDetail } from "@/lib/studio/types";
import type { StudioReviewClient } from "@/lib/studio/review";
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

beforeEach(() => {
  vi.stubEnv("PROPOSAL_SIGNING_KEY", Buffer.alloc(32, 24).toString("base64"));
  vi.stubEnv("STUDIO_THREADS", "true");
  vi.stubEnv("STUDIO_MCP_ENABLED", "false");
  vi.stubEnv("STUDIO_ASSISTANT_PROPOSALS", "false");
  h.invalidate.mockReset();
  h.chat.mockReset();
  h.detail = {
    thread: {
      id: "thread", title: "Local coffee", topic: "creation", mission_id: null,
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
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread" /></StudioReview.Provider>);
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
    await waitFor(() => expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ["thread"] }));
    fireEvent.click(screen.getByText("Show details"));
    expect(screen.getAllByText("Completed")).toHaveLength(2);
    expect(screen.getByText("Skipped")).toBeVisible();
  });
});

afterEach(() => vi.unstubAllEnvs());
