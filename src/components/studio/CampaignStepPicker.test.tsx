import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CampaignStepPicker } from "./CampaignStepPicker";

const language = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: language.lang, t: (key: string) => key }) }));

const steps = [
  { id: "caption", text: "撰寫文案", done: false },
  { id: "carousel", text: "規劃輪播內容", done: false },
  { id: "script", text: "撰寫短片腳本", done: false },
];

describe("CampaignStepPicker", () => {
  let restoreDialog: (() => void) | null = null;
  beforeEach(() => {
    language.lang = "zh";
    const proto = HTMLDialogElement.prototype;
    const show = Object.getOwnPropertyDescriptor(proto, "showModal");
    const close = Object.getOwnPropertyDescriptor(proto, "close");
    Object.defineProperties(proto, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
    });
    restoreDialog = () => {
      if (show) Object.defineProperty(proto, "showModal", show); else Reflect.deleteProperty(proto, "showModal");
      if (close) Object.defineProperty(proto, "close", close); else Reflect.deleteProperty(proto, "close");
    };
  });
  afterEach(() => { cleanup(); restoreDialog?.(); vi.restoreAllMocks(); });

  it("focuses the current suggestion and lets the creator choose another unfinished step", async () => {
    const onSelect = vi.fn();
    render(<CampaignStepPicker steps={steps} selectedId="caption" onSelect={onSelect} onClose={vi.fn()}/>);
    const dialog = screen.getByRole("dialog", { name: "想先做哪一步？" });
    const first = within(dialog).getByRole("button", { name: "撰寫文案" });
    await waitFor(() => expect(first).toHaveFocus());
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("button", { name: "撰寫短片腳本" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(dialog).getByRole("button", { name: "規劃輪播內容" }));
    expect(onSelect).toHaveBeenCalledWith("carousel");
  });

  it("cancels without changing the suggested step", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<CampaignStepPicker steps={steps} selectedId="script" onSelect={onSelect} onClose={onClose}/>);
    expect(screen.getByRole("button", { name: "撰寫短片腳本" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
