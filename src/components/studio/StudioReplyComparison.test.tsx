import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { replySections, revisionRequest } from "@/lib/studio/revision";
import type { StudioMessage } from "@/lib/studio/types";
import { StudioTranscript } from "./StudioTranscript";

const state = vi.hoisted(() => ({lang: "en"}));
vi.mock("@/lib/i18n", () => ({useI18n: () => ({lang: state.lang})}));

const proto = HTMLDialogElement.prototype;
const open = Object.getOwnPropertyDescriptor(proto, "showModal");
const close = Object.getOwnPropertyDescriptor(proto, "close");
const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const copy = vi.fn();
beforeEach(() => {
  state.lang = "en";
  copy.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:copy}});
  Object.defineProperties(proto, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});
afterEach(() => {
  cleanup();
  if (open) Object.defineProperty(proto, "showModal", open); else Reflect.deleteProperty(proto, "showModal");
  if (close) Object.defineProperty(proto, "close", close); else Reflect.deleteProperty(proto, "close");
  if (clipboard) Object.defineProperty(navigator,"clipboard",clipboard); else Reflect.deleteProperty(navigator,"clipboard");
});

const turn = (role: StudioMessage["role"], content: string): StudioMessage =>
  ({ id:crypto.randomUUID(),role,content,created_at:"2026-12-14" });
const revise = (zh = false) => turn("user",revisionRequest(["short"],(a,b) => zh ? a : b));
const history = [
  turn("assistant","Unrelated answer"), turn("user","Start again"),
  turn("assistant","**Original caption**"), revise(), turn("assistant","Second draft"),
  revise(true), turn("assistant","Final version"),
];
const change = vi.fn();
const transcript = (messages: StudioMessage[], busy=false, decision?:string) =>
  <StudioTranscript messages={messages} busy={busy} unsaved={[]} decision={decision}
    onDraft={change} onRefine={change}>{null}</StudioTranscript>;
const button = (name:string) => screen.getByRole("button",{name});

it("compares the latest pair, switches to the first draft and copies only the chosen version",async()=>{
  render(transcript(history));
  fireEvent.click(button("Compare"));
  const modal=within(screen.getByRole("dialog",{name:"Compare replies"}));
  expect(modal.getByText("Second draft")).toBeVisible();
  expect(modal.getByText("Final version")).toBeVisible();
  expect(modal.queryByText("Unrelated answer")).toBeNull();
  expect(copy).not.toHaveBeenCalled();
  const earlier=modal.getByRole("combobox",{name:"Compare with"});
  fireEvent.change(earlier,{target:{value:history[2].id}});
  expect(modal.getByText("Original caption",{selector:"strong"})).toBeVisible();
  expect(modal.queryByText("Second draft")).toBeNull();
  fireEvent.click(button("Copy original"));
  expect(await modal.findByText("Copied")).toBeVisible();
  expect(copy).toHaveBeenCalledWith("Original caption");
  fireEvent.change(earlier,{target:{value:history[4].id}});
  expect(modal.queryByText("Copied")).toBeNull();
  fireEvent.click(button("Copy latest"));
  await modal.findByText("Copied");
  expect(copy).toHaveBeenLastCalledWith("Final version");
  fireEvent.click(button("Close"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it("copies formatted replies as readable text instead of Markdown source", async () => {
  const rich = "## Opening\n\nTry **bold** and [notes](https://example.com).\n\n- One\n- Two\n\n1. First\n2. Second\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```";
  render(transcript([turn("assistant", rich)]));
  fireEvent.click(button("Copy"));
  expect(await screen.findByText("Copied")).toBeVisible();
  expect(copy).toHaveBeenCalledWith("Opening\n\nTry bold and notes.\n\n• One\n• Two\n\n1. First\n2. Second\n\nA | B\n1 | 2\n\nconst x = 1;");
  expect(copy.mock.calls[0][0]).not.toMatch(/\*\*|^#|\[notes\]|\| ---/m);
});

it("handles an edited bilingual request and keeps unsafe content inert when copying fails",async()=>{
  state.lang="zh";
  copy.mockRejectedValueOnce(new Error("unavailable"));
  render(transcript([turn("assistant","舊版 ![test](https://example.org/x)"),
    turn("user","保留標題\n"+revise(true).content+" 只用粵語。"),turn("assistant","簡短版本")]));
  fireEvent.click(button("比較版本"));
  const modal=within(screen.getByRole("dialog",{name:"比較回覆"}));
  expect(modal.queryByRole("img")).toBeNull();
  expect(modal.queryByRole("combobox")).toBeNull();
  fireEvent.click(button("複製原版"));
  expect(await modal.findByText("請手動複製")).toBeVisible();
  expect(modal.getByText("簡短版本")).toBeVisible();
});

it("does not group unrelated questions, missing turns, unfinished replies or choice prompts",()=>{
  const view=render(transcript(history,true));
  expect(screen.queryByRole("button",{name:"Compare"})).toBeNull();
  const last=turn("assistant","New");
  for (const messages of [
    [revise(),last],
    [turn("assistant","A. Tea\nB. Coffee"),revise(),last],
    [turn("assistant","Old"),turn("user","Another topic"),last],
    [turn("assistant","Old"),revise(),turn("user","Unanswered"),last],
  ]) {
    view.rerender(transcript(messages));
    expect(screen.queryByRole("button",{name:"Compare"})).toBeNull();
  }
  view.rerender(transcript(history,false,"Choose"));
  expect(screen.queryByRole("button",{name:"Compare"})).toBeNull();
});

it("drops an open comparison when the active response changes",()=>{
  const view=render(transcript(history));
  fireEvent.click(button("Compare"));
  view.rerender(transcript([turn("assistant","Different chat")]));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Second draft")).toBeNull();
});

it("passes only the chosen version to the brief editor without touching the clipboard",()=>{
  const edit=vi.fn();
  render(<StudioTranscript messages={history} busy={false} unsaved={[]} onDraft={edit} onRefine={change}>{null}</StudioTranscript>);
  fireEvent.click(button("Compare"));
  const modal=within(screen.getByRole("dialog"));
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(modal.getByRole("button",{name:"Edit revision 1 as a brief"}));
  expect(edit).toHaveBeenLastCalledWith("Second draft");
  fireEvent.change(modal.getByRole("combobox"),{target:{value:history[2].id}});
  fireEvent.click(modal.getByRole("button",{name:"Edit original as a brief"}));
  expect(edit).toHaveBeenLastCalledWith("**Original caption**");
  fireEvent.click(modal.getByRole("button",{name:"Edit latest as a brief"}));
  expect(edit).toHaveBeenLastCalledWith("Final version");
  expect(edit).toHaveBeenCalledTimes(3);
  expect(copy).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

it("keeps comparison read-only when the parent disallows drafting",()=>{
  render(<StudioTranscript messages={history} busy={false} unsaved={[]} onRefine={change}>{null}</StudioTranscript>);
  fireEvent.click(button("Compare"));
  const modal=within(screen.getByRole("dialog"));
  expect(modal.getByRole("button",{name:"Copy latest"})).toBeVisible();
  expect(modal.queryByRole("button",{name:/brief/i})).toBeNull();
});

it("leaves a too-long reply available to copy and the other version available to edit",()=>{
  const edit=vi.fn();
  const pair=[turn("assistant","字".repeat(36001)),revise(),turn("assistant","Short version")];
  render(<StudioTranscript messages={pair} busy={false} unsaved={[]} onDraft={edit} onRefine={change}>{null}</StudioTranscript>);
  fireEvent.click(button("Compare"));
  const modal=within(screen.getByRole("dialog"));
  expect(modal.getByText("Too long for a brief")).toBeVisible();
  expect(modal.getByRole("button",{name:"Copy original"})).toBeEnabled();
  expect(modal.queryByRole("button",{name:"Edit original as a brief"})).toBeNull();
  fireEvent.click(modal.getByRole("button",{name:"Edit latest as a brief"}));
  expect(edit).toHaveBeenCalledOnce();
  expect(edit).toHaveBeenCalledWith("Short version");
});

it("round-trips emoji, paragraphs and the 12-section boundary without clipping",()=>{
  const text="字".repeat(2999)+"🌱"+"\n下一段"+"x".repeat(2998);
  const parts=replySections(text)!;
  expect(parts.join("")).toBe(text);
  expect(parts[1].startsWith("🌱")).toBe(true);
  expect(parts.every(section=>section.length<=3000)).toBe(true);
  expect(replySections("字".repeat(36000))).toHaveLength(12);
  expect(replySections("字".repeat(36001))).toBeNull();
  expect(replySections("    ")).toBeNull();
});
