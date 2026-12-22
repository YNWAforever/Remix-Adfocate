import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { StudioReview } from "@/lib/studio/review";
import { createReviewClient } from "@/studio-review/sample";
import type { StudioThread } from "@/lib/studio/types";
import { StudioWorkspace } from "./StudioWorkspace";

const app = vi.hoisted(() => ({ lang: "en" }));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => {}, useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a href="/creator">{children}</a>,
}));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: app.lang, t: (key: string) => key }) }));

const proto = HTMLDialogElement.prototype;
const show = Object.getOwnPropertyDescriptor(proto, "showModal");
const close = Object.getOwnPropertyDescriptor(proto, "close");
beforeEach(() => {
  app.lang = "en";
  Object.defineProperties(proto, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});
afterEach(() => {
  cleanup();
  if (show) Object.defineProperty(proto, "showModal", show); else Reflect.deleteProperty(proto, "showModal");
  if (close) Object.defineProperty(proto, "close", close); else Reflect.deleteProperty(proto, "close");
  vi.restoreAllMocks();
});

async function openWorkspace(messages: readonly string[]) {
  const client = createReviewClient();
  const thread = (await client.request<{ result: StudioThread }>("/studio/commands", {
    method: "POST",
    body: JSON.stringify({ action: "create_thread", payload: { title: "Outline", topic: "creation", initialPrompt: "" } }),
  })).result;
  for (const message of messages) await client.reply({ conversation_id: thread.conversation_id, message, locale: "en" });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={queryClient}>
    <StudioReview.Provider value={client}><StudioWorkspace threadId={thread.id}/></StudioReview.Provider>
  </QueryClientProvider>);
  await screen.findByRole("textbox", { name: app.lang === "en" ? "Continue the conversation" : "繼續討論" });
}

it("lists creator messages in place, jumps without sending and keeps the unsent draft", async () => {
  await openWorkspace(["Coffee launch idea", "A short caption [first]"]);
  const draft = screen.getByRole("textbox", { name: "Continue the conversation" });
  fireEvent.change(draft, { target: { value: "Keep this draft" } });
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network"));
  fireEvent.click(screen.getByRole("button", { name: "Conversation outline" }));

  const dialog = within(screen.getByRole("dialog", { name: "Conversation outline" }));
  expect(dialog.getByRole("status")).toHaveTextContent("2 of your messages");
  expect(dialog.getAllByRole("listitem")).toHaveLength(2);
  expect(dialog.getByRole("button", { name: "Go to message 1: Coffee launch idea" })).toBeVisible();
  const second = dialog.getByRole("button", { name: "Go to message 2: A short caption [first]" });
  fireEvent.click(second);

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByText("A short caption [first]")).toHaveFocus());
  expect(draft).toHaveValue("Keep this draft");
  expect(network).not.toHaveBeenCalled();
});

it("supports Traditional Chinese, returns focus on close and stays in the thread", async () => {
  app.lang = "zh";
  await openWorkspace(["先寫一個開張貼文。"]);
  const trigger = screen.getByRole("button", { name: "對話大綱" });
  fireEvent.click(trigger);
  const dialog = within(screen.getByRole("dialog", { name: "對話大綱" }));
  expect(dialog.getByRole("status")).toHaveTextContent("共 1 則你的訊息");
  expect(dialog.getByRole("button", { name: "前往訊息 1：先寫一個開張貼文。" })).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "關閉" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "對話大綱" })).toHaveFocus());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
