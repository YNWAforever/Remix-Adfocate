import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { CAMPAIGN_HOOK_LIMITS, proposeCampaignHooks } from "@/lib/studio/campaignHooks";
import { CampaignHookCard } from "./CampaignHookCard";

const language = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: language.lang, t: (key: string) => key }) }));

const campaign = createCampaignContext({
  scope: "creator-studio", id: "campaign-hook", revision: 1, updatedAt: "2026-12-18T00:00:00Z",
  title: "週末早午餐", objective: "吸引附近學生週末到店", audience: "附近大學生",
  channels: ["Instagram", "Reels"], deliverables: ["文案", "拍攝清單"], keyFacts: ["十點開門"], deadline: "2026-12-20",
});
const angle = "先從十點開門說起";
const button = (name: string) => screen.getByRole("button", { name });
const options = proposeCampaignHooks(campaign, "zh", angle);

describe("CampaignHookCard", () => {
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

  it("suggests hooks on request, keeps edits as a draft, and applies only a confirmed line", async () => {
    const changes: Array<string | null> = [];
    function Harness() {
      const [hook, setHook] = useState<string | null>(null);
      return <CampaignHookCard campaign={campaign} angle={angle} hook={hook} onChange={value => { changes.push(value); setHook(value); }}/>;
    }
    render(<Harness/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("選擇開場句"));
    const dialog = screen.getByRole("dialog", { name: "開場句" });
    for (const option of options) expect(within(dialog).getByRole("button", { name: option.text })).toBeVisible();
    await waitFor(() => expect(button(options[0].text)).toHaveFocus());
    fireEvent.click(button(options[2].text));
    const field = screen.getByRole("textbox", { name: "開場句" });
    expect(field).toHaveValue(options[2].text);
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.change(field, { target: { value: "  先寫：十點開門，再帶出週末早午餐  " } });
    expect(changes).toEqual([]);
    fireEvent.click(button("使用這句開場"));
    expect(changes).toEqual(["先寫：十點開門，再帶出週末早午餐"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(button("修改開場句")).toHaveFocus());
    expect(button("修改開場句")).toHaveTextContent("先寫：十點開門，再帶出週末早午餐");

    fireEvent.click(button("修改開場句"));
    expect(screen.getByRole("textbox", { name: "開場句" })).toHaveValue("先寫：十點開門，再帶出週末早午餐");
    fireEvent.click(button(options[0].text));
    fireEvent.click(button("取消"));
    expect(changes).toHaveLength(1);
    expect(button("修改開場句")).toHaveTextContent("先寫：十點開門，再帶出週末早午餐");
    fireEvent.click(button("修改開場句"));
    fireEvent.click(button("清除開場句"));
    expect(changes.at(-1)).toBeNull();
    await waitFor(() => expect(button("選擇開場句")).toHaveFocus());
  });

  it("rejects empty and oversized edits and keeps the existing hook on cancel", async () => {
    const onChange = vi.fn();
    render(<CampaignHookCard campaign={campaign} angle={angle} hook="原有開場句" onChange={onChange}/>);
    fireEvent.click(button("修改開場句"));
    const field = screen.getByRole("textbox", { name: "開場句" });
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.click(button("使用這句開場"));
    expect(screen.getByRole("alert")).toHaveTextContent("請先填寫開場句。");
    fireEvent.change(field, { target: { value: "句".repeat(CAMPAIGN_HOOK_LIMITS.text + 1) } });
    fireEvent.click(button("使用這句開場"));
    expect(screen.getByRole("alert")).toHaveTextContent(`開場句最多 ${CAMPAIGN_HOOK_LIMITS.text} 個字元。`);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(button("取消"));
    await waitFor(() => expect(button("修改開場句")).toHaveFocus());
    expect(button("修改開場句")).toHaveTextContent("原有開場句");
  });

  it("accepts a custom English hook without choosing a suggestion first", () => {
    language.lang = "en";
    const onChange = vi.fn();
    render(<CampaignHookCard campaign={campaign} angle={angle} hook={null} onChange={onChange}/>);
    fireEvent.click(button("Choose an opening hook"));
    fireEvent.change(screen.getByRole("textbox", { name: "Opening hook" }), { target: { value: "Start with the first cup" } });
    fireEvent.click(button("Use this hook"));
    expect(onChange).toHaveBeenCalledWith("Start with the first cup");
  });
});
