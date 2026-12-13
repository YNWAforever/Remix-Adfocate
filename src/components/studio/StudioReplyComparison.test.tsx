import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { revisionRequest } from "@/lib/studio/revision";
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
  expect(copy).toHaveBeenCalledWith("**Original caption**");
  fireEvent.change(earlier,{target:{value:history[4].id}});
  expect(modal.queryByText("Copied")).toBeNull();
  fireEvent.click(button("Copy latest"));
  await modal.findByText("Copied");
  expect(copy).toHaveBeenLastCalledWith("Final version");
  fireEvent.click(button("Close"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(change).not.toHaveBeenCalled();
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
