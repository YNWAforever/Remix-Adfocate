import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createReviewCampaignClient } from "@/studio-review/campaignContext";
import { CampaignCapsule } from "./CampaignCapsule";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", t: (key: string) => key }) }));

function mockStudioDialog() {
  const prototype = HTMLDialogElement.prototype;
  const show = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(prototype, "close");
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  return () => {
    if (show) Object.defineProperty(prototype, "showModal", show); else Reflect.deleteProperty(prototype, "showModal");
    if (close) Object.defineProperty(prototype, "close", close); else Reflect.deleteProperty(prototype, "close");
  };
}

describe("CampaignCapsule", () => {
  let restoreDialog: () => void;
  beforeEach(() => { restoreDialog = mockStudioDialog(); });
  afterEach(() => { cleanup(); restoreDialog(); vi.restoreAllMocks(); });

  it("creates, edits and removes campaign context inside the composer", async () => {
    const client = createReviewCampaignClient();
    render(<CampaignCapsule client={client} brandId={null} />);
    const setup = await screen.findByRole("button", { name: "設定活動背景" });
    fireEvent.click(setup);
    const dialog = screen.getByRole("dialog", { name: "活動背景" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "活動名稱" }), { target: { value: "週末早午餐推廣" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "目標" }), { target: { value: "吸引附近上班族週末到店" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "受眾" }), { target: { value: "喜歡手沖的香港上班族" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "平台" }), { target: { value: "Instagram, Reels" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "交付內容" }), { target: { value: "文案, 30 秒短片" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "重要資料（每行一項）" }), { target: { value: "十點開門\n只限週末" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "儲存活動背景" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const active = screen.getByRole("button", { name: "活動背景：週末早午餐推廣" });
    expect(active).toBeVisible();
    const saved = (await client.read(null)).campaign!;
    expect(saved).toMatchObject({
      title: "週末早午餐推廣",
      objective: "吸引附近上班族週末到店",
      audience: "喜歡手沖的香港上班族",
      channels: ["Instagram", "Reels"],
      deliverables: ["文案", "30 秒短片"],
      keyFacts: ["十點開門", "只限週末"],
      revision: 1,
    });

    fireEvent.click(active);
    const edit = screen.getByRole("dialog", { name: "活動背景" });
    fireEvent.change(within(edit).getByRole("textbox", { name: "活動名稱" }), { target: { value: "週末早午餐及試飲" } });
    fireEvent.click(within(edit).getByRole("button", { name: "儲存活動背景" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await client.read(null)).campaign).toMatchObject({ revision: 2, title: "週末早午餐及試飲" });

    fireEvent.click(screen.getByRole("button", { name: "活動背景：週末早午餐及試飲" }));
    const removeDialog = screen.getByRole("dialog", { name: "活動背景" });
    fireEvent.click(within(removeDialog).getByRole("button", { name: "移除" }));
    expect(within(removeDialog).getByRole("alert")).toHaveTextContent("移除這個活動背景");
    fireEvent.click(within(removeDialog).getByRole("button", { name: "保留" }));
    fireEvent.click(within(removeDialog).getByRole("button", { name: "移除" }));
    fireEvent.click(within(removeDialog).getByRole("button", { name: "移除活動背景" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("button", { name: "設定活動背景" })).toBeVisible();
    expect((await client.read(null)).campaign).toBeNull();
  });

  it("keeps incomplete edits open, validates required fields, and confirms before closing dirty work", async () => {
    const client = createReviewCampaignClient();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<CampaignCapsule client={client} brandId="cafe" />);
    fireEvent.click(await screen.findByRole("button", { name: "設定活動背景" }));
    const dialog = screen.getByRole("dialog", { name: "活動背景" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "活動名稱" }), { target: { value: "只填名稱" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "儲存活動背景" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("請填寫活動名稱、目標和受眾");
    expect(within(dialog).getByRole("textbox", { name: "目標" })).toHaveFocus();
    expect((await client.read("cafe")).campaign).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(confirm).toHaveBeenCalledWith("放棄活動背景的未儲存修改？");
    expect(screen.getByRole("dialog", { name: "活動背景" })).toBeVisible();
    confirm.mockReturnValue(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
