import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { StudioReview } from "@/lib/studio/review";
import { createReviewClient } from "@/studio-review/sample";
import type { StudioThread } from "@/lib/studio/types";
import { StudioWorkspace } from "./StudioWorkspace";

const app = vi.hoisted(() => ({ navigate: vi.fn(), lang: "en" }));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => {}, useNavigate: () => app.navigate,
  Link: ({ children }: { children: ReactNode }) => <a href="/creator">{children}</a>,
}));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: app.lang, t: (key: string) => key }) }));

const proto = HTMLDialogElement.prototype;
const show = Object.getOwnPropertyDescriptor(proto, "showModal");
const close = Object.getOwnPropertyDescriptor(proto, "close");
beforeEach(() => {
  app.lang = "en";
  app.navigate.mockReset();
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

async function setup() {
  const client = createReviewClient();
  const create = async (title: string) => (await client.request<{ result: StudioThread }>("/studio/commands", {
    method: "POST", body: JSON.stringify({action:"create_thread",payload:{title,topic:"creation",initialPrompt:""}}),
  })).result;
  const first = await create("Weekend");
  const other = await create("Elsewhere");
  await client.reply({conversation_id:other.conversation_id, message:"Other-thread-only", locale:"en"});
  for (const message of ["Coffee [A+B]", "Write a caption", "New coffee angle"]) {
    await client.reply({ conversation_id:first.conversation_id, message, locale:"en" });
  }
  const send = vi.spyOn(client, "reply");
  const queryClient = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  const workspace = (id: string) => <QueryClientProvider client={queryClient}>
    <StudioReview.Provider value={client}><StudioWorkspace threadId={id}/></StudioReview.Provider>
  </QueryClientProvider>;
  const view = render(workspace(first.id));
  const draft = await screen.findByRole("textbox",{name:app.lang === "en" ? "Continue the conversation" : "繼續討論"});
  return {draft, send, switchThread: () => view.rerender(workspace(other.id))};
}

const dialog = () => within(screen.getByRole("dialog"));
const open = () => {
  const trigger = screen.getByRole("button", {name:"Find in chat"});
  fireEvent.click(trigger);
  return trigger;
};
const find = (value: string) => fireEvent.change(dialog().getByRole("searchbox"), { target: { value } });

it("finds a literal prompt, jumps in place and leaves the draft editable", async () => {
  const {draft, send} = await setup();
  fireEvent.change(draft, {target:{value:"Keep this draft"}});
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network"));
  open();
  expect(dialog().getByRole("searchbox")).toHaveFocus();
  find("  [a+b] ");
  expect(dialog().getByText("[A+B]",{selector:"mark"})).toBeVisible();
  fireEvent.click(dialog().getByRole("button",{name:/You.*Coffee/i}));
  await waitFor(() => expect(screen.getByText("Coffee [A+B]")).toHaveFocus());
  expect(draft).toHaveValue("Keep this draft");
  expect(network).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(app.navigate).not.toHaveBeenCalled();
});

it("orders results newest first, filters by speaker and respects IME composition", async () => {
  const {send} = await setup();
  open();
  find("coffee");
  fireEvent.click(dialog().getByRole("button",{name:"You"}));
  const results = within(dialog().getByRole("list")).getAllByRole("button");
  expect(results).toHaveLength(2);
  expect(results[0]).toHaveTextContent("New coffee angle");
  fireEvent.click(dialog().getByRole("button",{name:"Assistant"}));
  find("Caption ideas");
  expect(dialog().getByRole("list")).not.toHaveTextContent("**");
  expect(dialog().getByText("Caption ideas",{selector:"mark"})).toBeVisible();
  const input = dialog().getByRole("searchbox");
  fireEvent.keyDown(input,{key:"Enter",isComposing:true});
  expect(dialog().getByRole("searchbox")).toHaveFocus();
  fireEvent.keyDown(input,{key:"Enter"});
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement?.tagName).toBe("ARTICLE"));
  expect(send).not.toHaveBeenCalled();
});

it("returns focus to Find in chat after Escape and keeps the draft", async () => {
  const { draft } = await setup();
  fireEvent.change(draft, { target: { value: "Keep this note" } });
  const trigger = open();
  expect(dialog().getByRole("searchbox")).toHaveFocus();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: true, cancelable: true }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(draft).toHaveValue("Keep this note");
});

it("excludes drafts and other chats, then resets the search on close and thread changes",async()=>{
  const {draft,switchThread}=await setup();
  fireEvent.change(draft,{target:{value:"unsent-only"}});
  const trigger=open();
  for (const value of ["Other-thread-only","unsent-only"]) {
    find(value);
    expect(dialog().getByRole("status")).toHaveTextContent("No matching messages");
  }
  fireEvent.click(dialog().getByRole("button",{name:"Close"}));
  await waitFor(() => expect(trigger).toHaveFocus());
  open();
  expect(dialog().getByRole("searchbox")).toHaveValue("");
  find("Coffee");
  switchThread();
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  await screen.findByText("Other-thread-only");
  open();
  expect(dialog().getByRole("searchbox")).toHaveValue("");
  expect(dialog().queryByText(/Coffee/)).toBeNull();
});

it("offers Traditional Chinese search controls and safely displays a literal search",async()=>{
  app.lang="zh";
  await setup();
  fireEvent.click(screen.getByRole("button",{name:"搜尋這段對話"}));
  expect(dialog().getByRole("searchbox",{name:"搜尋訊息"})).toBeVisible();
  find(".*");
  expect(dialog().getByRole("status")).toHaveTextContent("沒有符合的訊息");
});

it("keeps untrusted text inert and only simplifies assistant formatting in search previews", async()=>{
  const { StudioMessageSearch } = await import("./StudioMessageSearch");
  const content = "## Coffee **launch** <img src=x>";
  render(<StudioMessageSearch messages={[
    {id:"a", role:"user", content, created_at:"2026-12-14"},
    {id:"b", role:"assistant", content, created_at:"2026-12-14"},
  ]} onClose={vi.fn()} onJump={vi.fn()}/>);
  find("Coffee launch");
  expect(dialog().getByRole("status")).toHaveTextContent("1 message");
  expect(dialog().getByRole("list")).toHaveTextContent("Coffee launch <img src=x>");
  expect(dialog().queryByRole("img")).toBeNull();
  find("**launch**");
  expect(dialog().getByRole("status")).toHaveTextContent("1 message");
  expect(dialog().getByRole("list")).toHaveTextContent("You");
});
