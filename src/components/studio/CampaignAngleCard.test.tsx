import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { CAMPAIGN_ANGLE_LIMITS, proposeCampaignAngles } from "@/lib/studio/campaignAngle";
import { CampaignAngleCard } from "./CampaignAngleCard";

const language = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: language.lang, t: (key: string) => key }) }));

const campaign = createCampaignContext({
  scope: "creator-studio", id: "campaign-angle", revision: 1, updatedAt: "2026-12-18T00:00:00Z",
  title: "週末早午餐", objective: "吸引附近學生週末到店", audience: "附近大學生",
  channels: ["Instagram", "Reels"], deliverables: ["文案", "拍攝清單"], keyFacts: ["十點開門"], deadline: "2026-12-20",
});

const button = (name: string) => screen.getByRole("button", { name });
const options = proposeCampaignAngles(campaign, "zh");

describe("CampaignAngleCard", () => {
  beforeEach(() => {
    language.lang = "zh";
    const proto = HTMLDialogElement.prototype;
    const show = Object.getOwnPropertyDescriptor(proto, "showModal");
    const close = Object.getOwnPropertyDescriptor(proto, "close");
    Object.defineProperties(proto, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
    });
    return () => {
      if (show) Object.defineProperty(proto, "showModal", show); else Reflect.deleteProperty(proto, "showModal");
      if (close) Object.defineProperty(proto, "close", close); else Reflect.deleteProperty(proto, "close");
    };
  });
  afterEach(() => { cleanup(); });

  it("keeps the choice compact until opened and requires confirmation before changing an angle", async () => {
    const changes: Array<string | null> = [];
    function Harness() {
      const [angle, setAngle] = useState<string | null>(null);
      return <CampaignAngleCard campaign={campaign} angle={angle} onChange={value => { changes.push(value); setAngle(value); }}/>;
    }
    render(<Harness/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("選擇活動角度"));
    const dialog = screen.getByRole("dialog", { name: "活動角度" });
    for (const option of options) expect(within(dialog).getByRole("button", { name: option.text })).toBeVisible();
    fireEvent.click(button(options[0].text));
    const field = screen.getByRole("textbox", { name: "活動角度" });
    expect(field).toHaveValue(options[0].text);
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.change(field, { target: { value: "  用鏡頭展示十點開門  " } });
    expect(changes).toEqual([]);
    fireEvent.click(button("使用這個角度"));
    expect(changes).toEqual(["用鏡頭展示十點開門"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(button("修改活動角度")).toHaveFocus());
    expect(button("修改活動角度")).toHaveTextContent("用鏡頭展示十點開門");
    fireEvent.click(button("修改活動角度"));
    expect(screen.getByRole("textbox", { name: "活動角度" })).toHaveValue("用鏡頭展示十點開門");
    fireEvent.click(button(options[1].text));
    fireEvent.click(button("取消"));
    expect(changes).toHaveLength(1);
    expect(button("修改活動角度")).toHaveTextContent("用鏡頭展示十點開門");
    fireEvent.click(button("修改活動角度"));
    fireEvent.click(button("清除角度"));
    expect(changes.at(-1)).toBeNull();
    await waitFor(() => expect(button("選擇活動角度")).toHaveFocus());
  });

  it("rejects empty and oversized edits, then returns focus on cancel", async () => {
    const onChange = vi.fn();
    render(<CampaignAngleCard campaign={campaign} angle={null} onChange={onChange}/>);
    fireEvent.click(button("選擇活動角度"));
    const field = screen.getByRole("textbox", { name: "活動角度" });
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.click(button("使用這個角度"));
    expect(screen.getByRole("alert")).toHaveTextContent("請先填寫活動角度。");
    fireEvent.change(field, { target: { value: "角".repeat(CAMPAIGN_ANGLE_LIMITS.text + 1) } });
    fireEvent.click(button("使用這個角度"));
    expect(screen.getByRole("alert")).toHaveTextContent(`活動角度最多 ${CAMPAIGN_ANGLE_LIMITS.text} 個字元。`);
    fireEvent.click(button("取消"));
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(button("選擇活動角度")).toHaveFocus());
  });

  it("accepts a custom English angle without requiring a suggested option", () => {
    language.lang = "en";
    const onChange = vi.fn();
    render(<CampaignAngleCard campaign={campaign} angle={null} onChange={onChange}/>);
    fireEvent.click(button("Choose a campaign angle"));
    const field = screen.getByRole("textbox", { name: "Campaign angle" });
    fireEvent.change(field, { target: { value: "Film the first cup of coffee" } });
    fireEvent.click(button("Use this angle"));
    expect(onChange).toHaveBeenCalledWith("Film the first cup of coffee");
  });
});
