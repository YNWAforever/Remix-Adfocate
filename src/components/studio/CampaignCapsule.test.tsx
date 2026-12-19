import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createReviewCampaignClient } from "@/studio-review/campaignContext";
import {
  campaignDraftFromContext,
  suggestCampaignContext,
  suggestCampaignContextUpdate,
} from "@/lib/studio/campaignContextSuggestion";
import { CampaignCapsule, type CampaignUndoAction } from "./CampaignCapsule";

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

  it("offers explicit message details for review without saving and preserves unrelated existing fields", async () => {
    const client = createReviewCampaignClient();
    const existing = await client.save({
      requestId: "existing",
      brandId: "cafe",
      expectedRevision: 0,
      draft: {
        title: "Existing campaign",
        objective: "Existing goal",
        audience: "Existing audience",
        channels: ["Instagram"],
        deliverables: ["Caption"],
        keyFacts: ["Keep this approved fact"],
        deadline: null,
      },
    });
    const suggestion = suggestCampaignContext(
      "Launch weekend brunch for Hong Kong office workers on Instagram and Reels, "
      + "deadline 2026-12-20. Include a caption and reel script.",
    )!;
    render(<CampaignCapsule client={client} brandId="cafe" suggestion={suggestion}/>);
    const region = await screen.findByRole("region", { name: "活動背景建議" });
    expect(region).toHaveTextContent("Weekend brunch");
    expect(region).toHaveTextContent("Hong Kong office workers");
    expect(region).toHaveTextContent("Instagram · Reels");
    expect((await client.read("cafe")).campaign).toEqual(existing);

    fireEvent.click(within(region).getByRole("button", { name: "檢視及編輯" }));
    const dialog = screen.getByRole("dialog", { name: "活動背景" });
    expect(within(dialog).getByRole("textbox", { name: "活動名稱" })).toHaveValue("Weekend brunch");
    expect(within(dialog).getByRole("textbox", { name: "目標" })).toHaveValue("Launch weekend brunch");
    expect(within(dialog).getByRole("textbox", { name: "受眾" })).toHaveValue("Hong Kong office workers");
    expect(within(dialog).getByRole("textbox", { name: "平台" })).toHaveValue("Instagram, Reels");
    expect(within(dialog).getByRole("textbox", { name: "交付內容" })).toHaveValue("Caption, Reel script");
    expect(within(dialog).getByRole("textbox", { name: "重要資料（每行一項）" })).toHaveValue("Keep this approved fact");
    expect(within(dialog).getByLabelText("截止日期")).toHaveValue("2026-12-20");
    expect((await client.read("cafe")).campaign).toEqual(existing);

    fireEvent.change(within(dialog).getByRole("textbox", { name: "活動名稱" }), {
      target: { value: "Weekend brunch and tasting" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "儲存活動背景" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await client.read("cafe")).campaign).toMatchObject({
      title: "Weekend brunch and tasting",
      objective: "Launch weekend brunch",
      audience: "Hong Kong office workers",
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption", "Reel script"],
      keyFacts: ["Keep this approved fact"],
      deadline: "2026-12-20",
      revision: existing.revision + 1,
    });
    await waitFor(() => expect(screen.queryByRole("region", { name: "活動背景建議" })).toBeNull());
  });

  it("dismisses one suggestion without saving and shows a later different suggestion", async () => {
    const client = createReviewCampaignClient();
    const first = suggestCampaignContext(
      "Launch weekend brunch for Hong Kong office workers on Instagram, deadline 2026-12-20.",
    )!;
    const view = render(<CampaignCapsule client={client} brandId={null} suggestion={first}/>);
    const region = await screen.findByRole("region", { name: "活動背景建議" });
    fireEvent.click(within(region).getByRole("button", { name: "先不用" }));
    expect(screen.getByRole("region", { name: "活動背景建議" })).toHaveTextContent("建議已隱藏");
    expect((await client.read(null)).campaign).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("region", { name: "活動背景建議" })).toHaveTextContent("Weekend brunch");
    expect(screen.queryByRole("button", { name: "復原建議" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "檢視及編輯" })).toHaveFocus());
    fireEvent.click(within(region).getByRole("button", { name: "先不用" }));

    const second = suggestCampaignContext(
      "Launch weekday tea set for nearby students on Instagram, deadline 2026-12-24.",
    )!;
    view.rerender(<CampaignCapsule client={client} brandId={null} suggestion={second}/>);
    expect(await screen.findByRole("region", { name: "活動背景建議" })).toHaveTextContent("Weekday tea set");
    expect(screen.queryByRole("button", { name: "復原建議" })).toBeNull();
    expect((await client.read(null)).campaign).toBeNull();
  });

  it("offers explicit corrections to an active campaign without changing it before confirmation", async () => {
    const client = createReviewCampaignClient();
    const existing = await client.save({
      requestId: "existing-for-update",
      brandId: null,
      expectedRevision: 0,
      draft: {
        title: "Weekend brunch",
        objective: "Bring nearby office workers in",
        audience: "Hong Kong office workers",
        channels: ["Instagram", "Reels"],
        deliverables: ["Caption"],
        keyFacts: ["Opens at 10:00"],
        deadline: "2026-12-20",
      },
    });
    const suggestion = suggestCampaignContextUpdate(
      "Change the deadline to 2027-01-05 and focus only on Instagram.",
      campaignDraftFromContext(existing),
    )!;
    render(<CampaignCapsule client={client} brandId={null} suggestion={suggestion} suggestionKind="update"/>);
    const region = await screen.findByRole("region", { name: "活動背景建議" });
    expect(region).toHaveTextContent("Instagram");
    expect(region).toHaveTextContent("2027-01-05");
    expect(region).not.toHaveTextContent("Caption");
    expect((await client.read(null)).campaign).toEqual(existing);
    fireEvent.click(within(region).getByRole("button", { name: "檢視及編輯" }));
    const dialog = screen.getByRole("dialog", { name: "活動背景" });
    expect(within(dialog).getByRole("textbox", { name: "平台" })).toHaveValue("Instagram");
    expect(within(dialog).getByLabelText("截止日期")).toHaveValue("2027-01-05");
    expect(within(dialog).getByRole("textbox", { name: "交付內容" })).toHaveValue("Caption");
    fireEvent.click(within(dialog).getByRole("button", { name: "儲存活動背景" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await client.read(null)).campaign).toMatchObject({
      title: "Weekend brunch",
      channels: ["Instagram"],
      deadline: "2027-01-05",
      deliverables: ["Caption"],
      revision: 2,
    });
  });

  const original = {
    title: "Weekend brunch", objective: "Bring nearby office workers in", audience: "Hong Kong office workers",
    channels: ["Instagram"], deliverables: ["Caption"], keyFacts: ["Opens at 10:00"], deadline: "2026-12-20",
  };
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  it("reviews an explicitly cleared deadline and final channel without refilling either", async () => {
    const client = createReviewCampaignClient();
    const saved = await client.save({ requestId: "create", brandId: null, expectedRevision: 0, draft: original });
    const suggestion = suggestCampaignContextUpdate("取消截止日期，移除 Instagram。", original)!;
    render(<CampaignCapsule client={client} brandId={null} suggestion={suggestion} suggestionKind="update"/>);
    const region = await screen.findByRole("region", { name: "活動背景建議" });
    expect(region).toHaveTextContent("移除截止日期");
    expect(region).toHaveTextContent("移除所有平台");
    click("檢視及編輯");
    expect(screen.getByLabelText("截止日期")).toHaveValue("");
    expect(screen.getByLabelText("平台")).toHaveValue("");
    expect(client.current(null)).toEqual(saved);
    click("儲存活動背景");
    await closed();
    expect(client.current(null)).toMatchObject({ ...original, channels: [], deadline: null, revision: 2 });
  });

  it("asks for confirmation before undoing first creation and lets the creator keep it", async () => {
    const client = createReviewCampaignClient();
    render(<CampaignCapsule client={client} brandId={null}/>);
    fireEvent.click(await screen.findByRole("button", { name: "設定活動背景" }));
    for (const [label, value] of [["活動名稱", original.title], ["目標", original.objective], ["受眾", original.audience]]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    click("儲存活動背景");
    await closed();
    click("復原上次儲存");
    expect(screen.getByRole("alert")).toHaveTextContent("移除這個活動背景");
    expect(client.current(null)?.title).toBe(original.title);
    click("保留");
    await closed();
    expect(client.current(null)?.title).toBe(original.title);
    click("復原上次儲存");
    click("移除活動背景");
    await closed();
    expect(client.current(null)).toBeNull();
    expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull();
  });

  async function editedCampaign() {
    const client = createReviewCampaignClient();
    const saved = await client.save({ requestId: "original", brandId: null, expectedRevision: 0, draft: original });
    const view = render(<CampaignCapsule client={client} brandId={null} threadId="a"/>);
    fireEvent.click(await screen.findByRole("button", { name: "活動背景：Weekend brunch" }));
    fireEvent.change(screen.getByLabelText("活動名稱"), { target: { value: "Updated campaign" } });
    click("儲存活動背景");
    await closed();
    return { client, view, saved };
  }

  it("opens undo as an editable draft, applies only on save, and restores a removal under a new identity", async () => {
    const { client, saved } = await editedCampaign();
    const current = client.current(null);
    click("復原上次儲存");
    expect(screen.getByLabelText("活動名稱")).toHaveValue(original.title);
    expect(client.current(null)).toEqual(current);
    click("取消");
    await closed();
    expect(client.current(null)).toEqual(current);
    click("復原上次儲存");
    fireEvent.change(screen.getByLabelText("活動名稱"), { target: { value: "Edited recovery" } });
    click("儲存活動背景");
    await closed();
    expect(client.current(null)).toMatchObject({ ...original, id: saved.id, revision: 3, title: "Edited recovery" });
    expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull();
    click("活動背景：Edited recovery");
    click("移除");
    click("移除活動背景");
    await closed();
    click("復原移除");
    expect(client.current(null)).toBeNull();
    expect(screen.getByLabelText("活動名稱")).toHaveValue("Edited recovery");
    click("取消");
    await closed();
    expect(client.current(null)).toBeNull();
    click("復原移除");
    click("儲存活動背景");
    await closed();
    expect(client.current(null)).toMatchObject({ ...original, title: "Edited recovery", revision: 1 });
    expect(client.current(null)?.id).not.toBe(saved.id);
    expect(screen.queryByRole("button", { name: "復原移除" })).toBeNull();
  });

  it("retires undo on thread or brand switches, even while the editor is open", async () => {
    const { client, view } = await editedCampaign();
    click("復原上次儲存");
    view.rerender(<CampaignCapsule client={client} brandId={null} threadId="b"/>);
    await screen.findByRole("button", { name: "活動背景：Updated campaign" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull();
    click("活動背景：Updated campaign");
    view.rerender(<CampaignCapsule client={client} brandId="other" threadId="b"/>);
    await screen.findByRole("button", { name: "設定活動背景" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(client.current("other")).toBeNull();
  });

  it("rejects stale recovery on open or save and reloads the current campaign", async () => {
    for (const alreadyOpen of [false, true]) {
      const { client, view, saved } = await editedCampaign();
      if (alreadyOpen) click("復原上次儲存");
      await client.save({ requestId: "new", brandId: null, expectedId: saved.id, expectedRevision: 2,
        draft: { ...original, title: "Latest" } });
      click(alreadyOpen ? "儲存活動背景" : "復原上次儲存");
      await screen.findByRole("button", { name: "活動背景：Latest" });
      expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(client.current(null)?.revision).toBe(3);
      view.unmount();
    }
  });

  it("hides the repeated campaign chip while a matching plan owns the title, and still opens from the plan", async () => {
    const client = createReviewCampaignClient();
    await client.save({
      requestId: "quiet-chip", brandId: null, expectedRevision: 0,
      draft: {
        title: "週末早午餐", objective: "吸引附近學生", audience: "附近大學生",
        channels: ["Instagram"], deliverables: ["文案"], keyFacts: [], deadline: null,
      },
    });
    const view = render(<CampaignCapsule client={client} brandId={null} chipHidden openSignal={0}/>);
    await waitFor(() => expect(screen.queryByRole("button", { name: "活動背景：週末早午餐" })).toBeNull());
    view.rerender(<CampaignCapsule client={client} brandId={null} chipHidden openSignal={1}/>);
    const dialog = await screen.findByRole("dialog", { name: "活動背景" });
    expect(within(dialog).getByRole("textbox", { name: "活動名稱" })).toHaveValue("週末早午餐");
  });

  it("publishes one recovery action for a matching plan and hides the separate undo row until the plan stops matching", async () => {
    const { client, view } = await editedCampaign();
    const actions: Array<CampaignUndoAction | null> = [];
    view.rerender(<CampaignCapsule client={client} brandId={null} threadId="a" chipHidden hideUndo
      onUndoChange={action => { actions.push(action); }}/>);
    await waitFor(() => expect(actions.at(-1)).toMatchObject({ label: "復原上次儲存", disabled: false }));
    expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull();
    const action = actions.at(-1)!;
    act(() => { action.onRecover(); });
    const dialog = await screen.findByRole("dialog", { name: "活動背景" });
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(client.current(null)?.title).toBe("Updated campaign");

    view.rerender(<CampaignCapsule client={client} brandId={null} threadId="a" chipHidden/>);
    const outside = screen.getByRole("button", { name: "復原上次儲存" });
    expect(outside.closest(".cs-campaign-slot-row")).not.toBeNull();
  });
});
