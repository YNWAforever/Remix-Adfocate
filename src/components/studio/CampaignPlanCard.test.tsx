import { createRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createCampaignContext } from "@/lib/planning/campaignContext";
import { suggestCampaignNextRequest } from "@/lib/studio/campaignPlan";
import { createReviewCampaignPlanClient } from "@/studio-review/campaignPlan";
import { CampaignPlanCard } from "./CampaignPlanCard";

const language = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: language.lang, t: (key: string) => key }) }));

function context(overrides: Partial<{ title: string; revision: number; updatedAt: string }> = {}) {
  return createCampaignContext({
    scope: "creator-studio",
    id: "campaign-weekend",
    revision: 1,
    updatedAt: "2026-12-18T00:00:00Z",
    title: "週末早午餐",
    objective: "吸引附近學生週末到店",
    audience: "附近大學生",
    channels: ["Instagram", "Reels"],
    deliverables: ["文案", "拍攝清單"],
    keyFacts: ["十點開門"],
    deadline: "2026-12-20",
    ...overrides,
  });
}

const reference = (campaign: ReturnType<typeof context>) => ({
  campaignId: campaign.id,
  campaignVersion: campaign.contextVersion,
  campaignTitle: campaign.title,
});

describe("CampaignPlanCard", () => {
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

  it("offers a plan after campaign confirmation, remembers Not now and reappears after a campaign change", async () => {
    const client = createReviewCampaignPlanClient();
    const onDismiss = vi.fn();
    const first = context();
    const view = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={null} onDismiss={onDismiss}/>);
    expect(screen.queryByRole("region", { name: "活動計劃建議" })).toBeNull();
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={first} deferProposal onDismiss={onDismiss}/>);
    expect(screen.queryByRole("region", { name: "活動計劃建議" })).toBeNull();
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={first} onDismiss={onDismiss}/>);
    expect(screen.getByRole("region", { name: "活動計劃建議" })).toHaveTextContent("週末早午餐 · 4 個建議步驟");
    expect(client.current("thread-a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "先不用" }));
    expect(screen.getByRole("region", { name: "活動計劃建議" })).toHaveTextContent("計劃建議已隱藏");
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(client.isDismissed("thread-a", first.contextVersion)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("region", { name: "活動計劃建議" })).toHaveTextContent("為這次活動編排步驟？");
    expect(client.isDismissed("thread-a", first.contextVersion)).toBe(false);
    expect(screen.queryByRole("button", { name: "復原建議" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "檢視計劃" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "先不用" }));
    const updated = context({ revision: 2, updatedAt: "2026-12-18T01:00:00Z", title: "週末早午餐及試飲" });
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated} onDismiss={onDismiss}/>);
    expect(screen.getByRole("region", { name: "活動計劃建議" })).toHaveTextContent("週末早午餐及試飲 · 4 個建議步驟");
  });

  it("guides the creator to the first unfinished step right after confirming and carries the chosen angle", () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current} campaignAngle="先問附近大學生"/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");
    expect(screen.getByRole("button", { name: "查看步驟" })).toBeVisible();
    const suggestion = screen.getByRole("group", { name: "下一步建議" });
    expect(suggestion).toHaveTextContent("撰寫文案");
    fireEvent.click(within(suggestion).getByRole("button", { name: "檢視要求" }));
    expect(screen.getByRole("textbox", { name: "下一步訊息" })).toHaveValue(
      "請協助我完成下一個活動步驟：「撰寫文案」。截止日期是 2026-12-20。"
      + "請使用已確認的活動背景，缺少的資料先問我。\n\n活動角度：先問附近大學生",
    );
  });

  it("offers editable opening hooks after an angle is confirmed and clears the old hook when the angle changes", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    function Harness() {
      const [angle, setAngle] = useState<string | null>("先從十點開門說起");
      const [hook, setHook] = useState<string | null>(null);
      return <CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
        campaignAngle={angle} campaignHook={hook}
        onCampaignAngleChange={value => { setAngle(value); if (value !== angle) setHook(null); }}
        onCampaignHookChange={setHook}/>;
    }
    render(<Harness/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(screen.getByRole("button", { name: "選擇開場句" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "選擇開場句" }));
    const dialog = screen.getByRole("dialog", { name: "開場句" });
    fireEvent.click(within(dialog).getByRole("button", { name: /十點開門/ }));
    const hook = "十點開門，剛好趕上週末早午餐";
    fireEvent.change(within(dialog).getByRole("textbox", { name: "開場句" }), { target: { value: hook } });
    fireEvent.click(within(dialog).getByRole("button", { name: "使用這句開場" }));
    const summary = screen.getByRole("button", { name: "編輯創作方向" });
    expect(summary).toHaveTextContent(hook);
    expect(summary).not.toHaveTextContent("創作方向");
    expect(summary).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    await waitFor(() => expect(summary).toHaveFocus());
    fireEvent.click(summary);
    expect(summary).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "修改開場句" })).toHaveTextContent(hook);
    fireEvent.click(summary);
    expect(summary).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const request = screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement;
    expect(request.value).toContain(`活動角度：先從十點開門說起`);
    expect(request.value).toContain(`開場：${hook}`);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "編輯創作方向" }));
    expect(screen.getByRole("button", { name: "修改開場句" })).toHaveTextContent(hook);
    fireEvent.click(screen.getByRole("button", { name: "修改活動角度" }));
    fireEvent.click(screen.getByRole("button", { name: "以附近大學生可能會問的問題開場，再用活動資料解答。" }));
    fireEvent.click(screen.getByRole("button", { name: "使用這個角度" }));
    expect(screen.getByRole("button", { name: "選擇開場句" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    expect((screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement).value).not.toContain(hook);
  });

  it("lets the creator choose another unfinished step and keeps the confirmed direction through reply completion", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    const onUseRequest = vi.fn(() => true);
    const angle = "先從十點開門說起";
    const hook = "十點開門，剛好趕上週末早午餐";
    const props = { client, threadId: "thread-a", brandId: null, campaign: current, campaignAngle: angle, campaignHook: hook, onUseRequest };
    const view = render(<CampaignPlanCard {...props}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    const chooser = () => screen.getByRole("button", { name: /^選擇其他步驟，目前是/ });
    expect(chooser()).toHaveAccessibleName("選擇其他步驟，目前是撰寫文案");
    fireEvent.click(chooser());
    let dialog = screen.getByRole("dialog", { name: "想先做哪一步？" });
    expect(within(dialog).getByRole("button", { name: "撰寫文案" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(chooser()).toHaveFocus());

    fireEvent.click(chooser());
    dialog = screen.getByRole("dialog", { name: "想先做哪一步？" });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "撰寫文案" })).toHaveFocus());
    fireEvent.click(within(dialog).getByRole("button", { name: "建立拍攝清單" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "檢視要求" })).toHaveFocus());
    const suggestion = screen.getByRole("group", { name: "下一步建議" });
    expect(suggestion).toHaveTextContent("已選步驟");
    expect(suggestion).toHaveTextContent("建立拍攝清單");
    expect(suggestion).not.toHaveTextContent("撰寫文案");
    const chosen = client.current("thread-a")?.steps.find(step => step.text === "建立拍攝清單");
    if (!chosen) throw new Error("Missing chosen step");
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, client.current("thread-a")!.campaignVersion)).toBe(chosen.id);
    fireEvent.click(within(suggestion).getByRole("button", { name: "先不用" }));
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("建立拍攝清單");
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("已選步驟");

    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const request = screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement;
    expect(request.value).toContain("建立拍攝清單");
    expect(request.value).toContain(`活動角度：${angle}`);
    expect(request.value).toContain(`開場：${hook}`);
    fireEvent.click(screen.getByRole("button", { name: "加入對話" }));
    expect(onUseRequest).toHaveBeenCalledWith(expect.stringContaining(hook), chosen.id, expect.any(Function));
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");

    view.rerender(<CampaignPlanCard {...props} pendingReply={{ id: "reply-alt", message: "請先問我細節，再整理拍攝清單。", stepId: chosen.id }}/>);
    expect(screen.getByRole("region", { name: "計劃步驟回覆" })).toHaveTextContent("完成「建立拍攝清單」？");
    fireEvent.click(screen.getByRole("button", { name: "標記為完成" }));
    expect(client.current("thread-a")?.steps.find(step => step.id === chosen.id)?.done).toBe(true);
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, client.current("thread-a")!.campaignVersion)).toBeNull();
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("1 / 4 已完成");
    expect(screen.queryByRole("region", { name: "計劃步驟回覆" })).toBeNull();
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("撰寫文案");
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("下一步");
  });

  it("restores the creator's chosen unfinished step when an out-of-order completion is undone", () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "選擇其他步驟，目前是撰寫文案" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "想先做哪一步？" })).getByRole("button", { name: "建立拍攝清單" }));
    const chosenStepId = client.current("thread-a")!.steps.find(step => step.text === "建立拍攝清單")!.id;
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, client.current("thread-a")!.campaignVersion)).toBe(chosenStepId);
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    const chosen = screen.getByRole("checkbox", { name: "建立拍攝清單" });
    fireEvent.click(chosen);
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("1 / 4 已完成");
    const afterCompletion = screen.getByRole("group", { name: "下一步建議" });
    expect(afterCompletion).toHaveTextContent("下一步");
    expect(afterCompletion).toHaveTextContent("撰寫文案");
    expect(afterCompletion).not.toHaveTextContent("已選步驟");

    fireEvent.click(screen.getByRole("button", { name: "復原完成" }));
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");
    expect(screen.getByRole("checkbox", { name: "建立拍攝清單" })).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "復原完成" })).toBeNull();
    const restored = screen.getByRole("group", { name: "下一步建議" });
    expect(restored).toHaveTextContent("已選步驟");
    expect(restored).toHaveTextContent("建立拍攝清單");
    expect(restored).not.toHaveTextContent("撰寫文案");
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, client.current("thread-a")!.campaignVersion)).toBe(chosenStepId);
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    expect((screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement).value).toContain("建立拍攝清單");
  });

  it("minimizes the confirmed plan to its progress header without losing an open request and expands again on campaign change", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }, { id: "shots", text: "建立拍攝清單", done: false }] },
    });
    const view = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const request = screen.getByRole("textbox", { name: "下一步訊息" });
    fireEvent.change(request, { target: { value: "保留這段未加入的要求" } });
    const minimize = screen.getByRole("button", { name: "收起活動計劃" });
    expect(minimize).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(minimize);
    const expand = screen.getByRole("button", { name: "展開活動計劃" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(expand).toHaveFocus());
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 2 已完成");
    expect(screen.queryByRole("button", { name: "收起活動計劃" })).toBeNull();
    expect(screen.queryByRole("button", { name: "查看步驟" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "下一步訊息" })).toBeNull();
    fireEvent.click(expand);
    await waitFor(() => expect(screen.getByRole("button", { name: "收起活動計劃" })).toHaveFocus());
    expect(screen.getByRole("textbox", { name: "下一步訊息" })).toHaveValue("保留這段未加入的要求");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));

    fireEvent.click(screen.getByRole("button", { name: "收起活動計劃" }));
    expect(screen.getByRole("button", { name: "展開活動計劃" })).toBeVisible();
    const updated = context({ title: "Weekend brunch and tasting", revision: 2, updatedAt: "2026-12-19T00:00:00Z" });
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated}/>);
    await waitFor(() => expect(screen.queryByRole("button", { name: "展開活動計劃" })).toBeNull());
    expect(screen.getByText(/活動背景已更新/)).toBeVisible();
    expect(screen.getByRole("button", { name: "收起活動計劃" })).toBeVisible();
  });

  it("opens campaign context from the plan title and leaves the title plain when the campaign no longer matches", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }] },
    });
    const openCampaign = vi.fn();
    const view = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current} onOpenCampaign={openCampaign}/>);
    const title = screen.getByRole("button", { name: "活動背景：週末早午餐" });
    fireEvent.click(title);
    expect(openCampaign).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "收起活動計劃" }));
    expect(screen.getByRole("button", { name: "展開活動計劃" })).toHaveTextContent("展開");
    expect(screen.getByRole("button", { name: "活動背景：週末早午餐" })).toBeVisible();
    const updated = context({ title: "週末早午餐及試飲", revision: 2, updatedAt: "2026-12-19T00:00:00Z" });
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated} onOpenCampaign={openCampaign}/>);
    await waitFor(() => expect(screen.queryByRole("button", { name: "活動背景：週末早午餐" })).toBeNull());
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("週末早午餐");
  });

  it("keeps campaign undo in the plan header while minimized and removes it when the plan no longer matches", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }] },
    });
    const onRecover = vi.fn();
    const undoButtonRef = createRef<HTMLButtonElement>();
    const props = {
      client, threadId: "thread-a", brandId: null, campaign: current,
      campaignUndo: { label: "復原上次儲存", disabled: false, onRecover }, undoButtonRef,
    };
    const view = render(<CampaignPlanCard {...props}/>);
    const undo = screen.getByRole("button", { name: "復原上次儲存" });
    expect(undoButtonRef.current).toBe(undo);
    expect(undo).toHaveTextContent("復原上次儲存");
    fireEvent.click(undo);
    expect(onRecover).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "收起活動計劃" }));
    expect(screen.getByRole("button", { name: "展開活動計劃" })).toHaveTextContent("展開");
    expect(screen.getByRole("region", { name: "活動計劃" }).querySelector(".cs-campaign-undo")).toBe(undo);
    expect(undo).toBeVisible();
    const updated = context({ title: "週末早午餐及試飲", revision: 2, updatedAt: "2026-12-19T00:00:00Z" });
    view.rerender(<CampaignPlanCard {...props} campaign={updated} campaignUndo={null}/>);
    await waitFor(() => expect(screen.queryByRole("button", { name: "復原上次儲存" })).toBeNull());
  });

  it("restores a minimized plan after remount and opens an updated campaign for review", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }] },
    });
    const first = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    fireEvent.click(screen.getByRole("button", { name: "收起活動計劃" }));
    expect(client.isPlanMinimized("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBe(true);
    first.unmount();

    const restored = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    await waitFor(() => expect(screen.getByRole("button", { name: "展開活動計劃" })).toBeVisible());
    expect(screen.queryByRole("button", { name: "收起活動計劃" })).toBeNull();
    restored.unmount();

    const updated = context({ title: "週末早午餐及試飲", revision: 2, updatedAt: "2026-12-19T00:00:00Z" });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated}/>);
    await waitFor(() => expect(screen.getByText(/活動背景已更新/)).toBeVisible());
    expect(screen.getByRole("button", { name: "收起活動計劃" })).toBeVisible();
    expect(client.isPlanMinimized("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBe(false);
  });

  it("restores an explicit unfinished step after remount, including after undo restores its completion", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }, { id: "shots", text: "建立拍攝清單", done: false }] },
    });
    const props = { client, threadId: "thread-a", brandId: null, campaign: current };
    const first = render(<CampaignPlanCard {...props}/>);
    fireEvent.click(screen.getByRole("button", { name: "選擇其他步驟，目前是撰寫文案" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "想先做哪一步？" })).getByRole("button", { name: "建立拍攝清單" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("已選步驟");
    first.unmount();

    const restored = render(<CampaignPlanCard {...props}/>);
    const suggestion = screen.getByRole("group", { name: "下一步建議" });
    expect(suggestion).toHaveTextContent("已選步驟");
    expect(suggestion).toHaveTextContent("建立拍攝清單");
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "建立拍攝清單" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).not.toHaveTextContent("已選步驟");
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原完成" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("已選步驟");
    expect(client.currentNextStep("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBe("shots");
    restored.unmount();

    render(<CampaignPlanCard {...props}/>);
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("已選步驟");
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("建立拍攝清單");
  });

  it("keeps a dismissed next-step suggestion hidden after remount and restores it on request", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }, { id: "shots", text: "建立拍攝清單", done: false }] },
    });
    const props = { client, threadId: "thread-a", brandId: null, campaign: current };
    const first = render(<CampaignPlanCard {...props}/>);
    fireEvent.click(within(screen.getByRole("group", { name: "下一步建議" })).getByRole("button", { name: "先不用" }));
    expect(screen.queryByRole("button", { name: "檢視要求" })).toBeNull();
    expect(client.currentDismissedNextStep("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBe("caption");
    first.unmount();

    render(<CampaignPlanCard {...props}/>);
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("撰寫文案");
    expect(client.currentDismissedNextStep("thread-a", client.current("thread-a")!.id, current.contextVersion)).toBeNull();
  });

  it("preserves a first request across checklist toggles and removes it when the campaign goes away", () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    const props = { client, threadId: "thread-a", brandId: null, campaign: current };
    const view = render(<CampaignPlanCard {...props}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const request = () => screen.getByRole("textbox", { name: "下一步訊息" });
    fireEvent.change(request(), { target: { value: "保留這個修改" } });
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("button", { name: "收起步驟" }));
    expect(request()).toHaveValue("保留這個修改");
    view.rerender(<CampaignPlanCard {...props} campaign={null}/>);
    expect(screen.queryByRole("button", { name: "加入對話" })).toBeNull();
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    expect(screen.getByRole("checkbox", { name: "撰寫文案" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "移除計劃" })).toBeVisible();
    view.rerender(<CampaignPlanCard {...props}/>);
    expect(screen.queryByRole("textbox", { name: "下一步訊息" })).toBeNull();
    expect(screen.getByRole("button", { name: "檢視要求" })).toBeVisible();
  });

  it("lets the creator dismiss and restore the first-step suggestion before expanding the plan", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "caption", text: "撰寫文案", done: false }] },
    });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    const suggestion = screen.getByRole("group", { name: "下一步建議" });
    fireEvent.click(within(suggestion).getByRole("button", { name: "先不用" }));
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("撰寫文案");
  });

  it("lets the creator edit, reorder, remove, add and confirm steps, then track progress across edits", async () => {
    const client = createReviewCampaignPlanClient();
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={context()}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    const first = screen.getByRole("textbox", { name: "步驟 1" });
    expect(first).toHaveValue("撰寫文案");
    await waitFor(() => expect(first).toHaveFocus());
    expect(screen.getByRole("textbox", { name: "步驟 2" })).toHaveValue("建立拍攝清單");
    expect(screen.getByRole("textbox", { name: "步驟 3" })).toHaveValue("調整交付內容以配合 Reels");
    expect(screen.getByRole("textbox", { name: "步驟 4" })).toHaveValue("分享前核對重要資料與截止日期");
    fireEvent.change(first, { target: { value: "寫一段親切文案" } });
    fireEvent.click(screen.getByRole("button", { name: "上移步驟 2" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("建立拍攝清單");
    expect(screen.getByRole("textbox", { name: "步驟 2" })).toHaveValue("寫一段親切文案");
    fireEvent.click(screen.getByRole("button", { name: "復原移動" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("寫一段親切文案");
    expect(screen.getByRole("textbox", { name: "步驟 2" })).toHaveValue("建立拍攝清單");
    expect(screen.queryByRole("button", { name: "復原移動" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "上移步驟 2" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("建立拍攝清單");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "移除步驟 1" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("寫一段親切文案");
    fireEvent.click(screen.getByRole("button", { name: "復原移除" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("建立拍攝清單");
    expect(screen.queryByRole("button", { name: "復原移除" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "移除步驟 1" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("寫一段親切文案");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "加入步驟" }));
    const added = screen.getByRole("textbox", { name: "步驟 4" });
    expect(added).toHaveValue("");
    expect(added).toHaveFocus();
    fireEvent.change(added, { target: { value: "請朋友幫忙檢查" } });
    expect(client.current("thread-a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    const heading = screen.getByRole("heading", { name: "活動計劃" });
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");
    await waitFor(() => expect(heading).toHaveFocus());
    expect(client.current("thread-a")).toMatchObject({
      revision: 1,
      campaignId: context().id,
      steps: [
        { text: "寫一段親切文案", done: false },
        { text: "調整交付內容以配合 Reels", done: false },
        { text: "分享前核對重要資料與截止日期", done: false },
        { text: "請朋友幫忙檢查", done: false },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "寫一段親切文案" }));
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("1 / 4 已完成");
    expect(client.current("thread-a")?.steps[0].done).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "編輯計劃" }));
    const editFirst = screen.getByRole("textbox", { name: "步驟 1" });
    expect(editFirst).toHaveValue("寫一段親切文案");
    await waitFor(() => expect(editFirst).toHaveFocus());
    fireEvent.change(editFirst, { target: { value: "寫一段更親切的文案" } });
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("1 / 4 已完成");
    expect(client.current("thread-a")?.revision).toBe(3);
    expect(client.current("thread-a")?.steps).toHaveLength(4);
    expect(client.current("thread-a")?.steps[0]).toMatchObject({ text: "寫一段更親切的文案", done: true });
  });

  it("validates empty steps and asks before discarding unsaved plan edits", async () => {
    const client = createReviewCampaignPlanClient();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={context()}/>);
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(confirm).not.toHaveBeenCalled();
    const review = screen.getByRole("button", { name: "檢視計劃" });
    await waitFor(() => expect(review).toHaveFocus());
    fireEvent.click(review);
    fireEvent.change(screen.getByRole("textbox", { name: "步驟 1" }), { target: { value: "寫一段親切文案" } });
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(confirm).toHaveBeenCalledWith("放棄未確認的活動計劃修改？");
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("寫一段親切文案");
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("textbox", { name: "步驟 1" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "檢視計劃" }));
    for (let index = 0; index < 4; index += 1) fireEvent.click(screen.getByRole("button", { name: "移除步驟 1" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(screen.getByRole("alert")).toHaveTextContent("請至少加入一個步驟。");
    expect(screen.getByRole("button", { name: "加入步驟" })).toHaveFocus();
    expect(client.current("thread-a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "加入步驟" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(screen.getByRole("alert")).toHaveTextContent("請填寫每個步驟，或移除空白步驟。");
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveFocus();
    expect(client.current("thread-a")).toBeNull();
  });

  it("keeps the previous plan when campaign details change and lets the creator review, remove or keep it", async () => {
    const client = createReviewCampaignPlanClient();
    const onDismiss = vi.fn();
    const original = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(original),
      draft: { steps: [{ id: "caption", text: "舊版文案步驟", done: true }] },
    });
    const updated = context({ revision: 2, updatedAt: "2026-12-18T01:00:00Z", title: "週末早午餐及試飲" });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated} onDismiss={onDismiss}/>);
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("活動背景已更新");
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("1 / 1 已完成");
    fireEvent.click(screen.getByRole("button", { name: "檢視新計劃" }));
    expect(screen.getByRole("textbox", { name: "步驟 1" })).toHaveValue("撰寫文案");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(client.current("thread-a")).toMatchObject({ revision: 1, campaignTitle: "週末早午餐" });
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("活動背景已更新");
    fireEvent.click(screen.getByRole("button", { name: "檢視新計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "確認計劃" }));
    expect(client.current("thread-a")).toMatchObject({
      revision: 2, campaignVersion: updated.contextVersion, campaignTitle: "週末早午餐及試飲",
    });
    expect(client.current("thread-a")?.steps).toHaveLength(4);
    expect(client.current("thread-a")?.steps[0]).toMatchObject({ text: "撰寫文案", done: false });
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");
    expect(screen.getByRole("region", { name: "活動計劃" })).not.toHaveTextContent("活動背景已更新");
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("button", { name: "移除計劃" }));
    expect(screen.getByRole("alert")).toHaveTextContent("已勾選的進度也會清除");
    const keep = screen.getByRole("button", { name: "保留" });
    await waitFor(() => expect(keep).toHaveFocus());
    fireEvent.click(keep);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(client.current("thread-a")).toMatchObject({ revision: 2 });
    fireEvent.click(screen.getByRole("button", { name: "移除計劃" }));
    fireEvent.click(screen.getByRole("button", { name: "移除活動計劃" }));
    expect(client.current("thread-a")).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("計劃已移除");
    fireEvent.click(screen.getByRole("button", { name: "復原移除" }));
    expect(client.current("thread-a")?.steps).toHaveLength(4);
    expect(client.current("thread-a")?.steps[0]).toMatchObject({ text: "撰寫文案", done: false });
    expect(screen.queryByRole("button", { name: "復原移除" })).toBeNull();
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("0 / 4 已完成");
    expect(screen.queryByRole("region", { name: "活動計劃建議" })).toBeNull();
  });

  it("suggests the next unfinished step after progress and uses an edited request", async () => {
    const client = createReviewCampaignPlanClient();
    const onUseRequest = vi.fn(() => true);
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [
        { id: "caption", text: "撰寫文案", done: false },
        { id: "shot-list", text: "建立拍攝清單", done: false },
        { id: "review", text: "分享前核對重要資料", done: false },
      ] },
    });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current} onUseRequest={onUseRequest}/>);
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "撰寫文案" }));
    const next = screen.getByRole("group", { name: "下一步建議" });
    expect(next).toHaveTextContent("建立拍攝清單");
    expect(next).toHaveTextContent("截止日期 2026-12-20");
    expect(next).not.toHaveTextContent("分享前核對重要資料");
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const message = screen.getByRole("textbox", { name: "下一步訊息" });
    expect(message).toHaveValue(
      "請協助我完成下一個活動步驟：「建立拍攝清單」。截止日期是 2026-12-20。"
      + "請使用已確認的活動背景，缺少的資料先問我。",
    );
    await waitFor(() => expect(message).toHaveFocus());
    fireEvent.change(message, { target: { value: "請先問我營業時間，再幫我整理拍攝清單。" } });
    fireEvent.click(screen.getByRole("button", { name: "加入對話" }));
    expect(onUseRequest).toHaveBeenCalledWith("請先問我營業時間，再幫我整理拍攝清單。", "shot-list", expect.any(Function));
    expect(onUseRequest).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("textbox", { name: "下一步訊息" })).toBeNull();
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "建立拍攝清單" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("分享前核對重要資料");
    fireEvent.click(screen.getByRole("checkbox", { name: "分享前核對重要資料" }));
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    expect(screen.getByText("所有步驟已完成。")).toBeVisible();
  });

  it("dismisses the next-step suggestion until progress reopens that step", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [
        { id: "caption", text: "撰寫文案", done: false },
        { id: "shot-list", text: "建立拍攝清單", done: false },
        { id: "review", text: "分享前核對重要資料", done: false },
      ] },
    });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}/>);
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "撰寫文案" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("建立拍攝清單");
    fireEvent.click(screen.getByRole("button", { name: "先不用" }));
    expect(screen.queryByRole("group", { name: "下一步建議" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復原建議" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("建立拍攝清單");
    expect(screen.queryByRole("button", { name: "復原建議" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "檢視要求" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "先不用" }));
    expect(screen.getByRole("heading", { name: "活動計劃" })).toHaveFocus();
    fireEvent.click(screen.getByRole("checkbox", { name: "建立拍攝清單" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("分享前核對重要資料");
    expect(screen.queryByRole("button", { name: "復原建議" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "建立拍攝清單" }));
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("建立拍攝清單");
  });

  it("requires a non-empty request and keeps the editor open when the draft cannot take it", async () => {
    const client = createReviewCampaignPlanClient();
    const onUseRequest = vi.fn(() => false);
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "shot-list", text: "建立拍攝清單", done: true }, { id: "review", text: "分享前核對重要資料", done: false }] },
    });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current} onUseRequest={onUseRequest}/>);
    fireEvent.click(screen.getByRole("button", { name: "查看步驟" }));
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const message = screen.getByRole("textbox", { name: "下一步訊息" });
    fireEvent.change(message, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "加入對話" }));
    expect(screen.getByRole("alert")).toHaveTextContent("請先填寫訊息再加入對話。");
    expect(message).toHaveFocus();
    expect(onUseRequest).not.toHaveBeenCalled();
    fireEvent.change(message, { target: { value: "文".repeat(501) } });
    fireEvent.click(screen.getByRole("button", { name: "加入對話" }));
    expect(screen.getByRole("alert")).toHaveTextContent("500");
    expect(onUseRequest).not.toHaveBeenCalled();
    fireEvent.change(message, { target: { value: "幫我核對重要資料" } });
    fireEvent.click(screen.getByRole("button", { name: "加入對話" }));
    expect(onUseRequest).toHaveBeenCalledWith("幫我核對重要資料", "review", expect.any(Function));
    expect(screen.getByRole("alert")).toHaveTextContent("你的訊息草稿太長");
    expect(message).toBeVisible();
    expect(message).toHaveFocus();
  });

  it("offers to mark the linked plan step done after a reply and remembers dismissal for that reply", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [
        { id: "caption", text: "撰寫文案", done: true },
        { id: "shot-list", text: "建立拍攝清單", done: false },
        { id: "review", text: "分享前核對重要資料", done: false },
      ] },
    });
    const rewritten = "請先問我營業時間，再幫我整理拍攝清單。";
    const view = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "reply-user-1", message: rewritten, stepId: "shot-list" }}/>);
    const prompt = () => screen.queryByRole("region", { name: "計劃步驟回覆" });
    expect(prompt()).toHaveTextContent("回覆已準備好");
    expect(prompt()).toHaveTextContent("完成「建立拍攝清單」？");
    fireEvent.click(within(prompt()!).getByRole("button", { name: "先不用" }));
    expect(prompt()).toBeNull();
    expect(client.current("thread-a")?.steps[1].done).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "復原略過" }));
    expect(prompt()).toHaveTextContent("建立拍攝清單");
    expect(screen.queryByRole("button", { name: "復原略過" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "標記為完成" })).toHaveFocus());
    fireEvent.click(within(prompt()!).getByRole("button", { name: "先不用" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "活動計劃" })).toHaveFocus());
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "reply-user-2", message: rewritten, stepId: "shot-list" }}/>);
    expect(prompt()).toHaveTextContent("建立拍攝清單");
    expect(screen.queryByRole("button", { name: "復原略過" })).toBeNull();
    fireEvent.click(within(prompt()!).getByRole("button", { name: "標記為完成" }));
    expect(prompt()).toBeNull();
    expect(screen.getByRole("region", { name: "活動計劃" })).toHaveTextContent("2 / 3 已完成");
    expect(client.current("thread-a")?.steps[1].done).toBe(true);
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("分享前核對重要資料");
    await waitFor(() => expect(screen.getByRole("heading", { name: "活動計劃" })).toHaveFocus());
  });

  it("undoes the latest reply completion, then undoes a later checkbox completion", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [
        { id: "caption", text: "撰寫文案", done: true },
        { id: "shot-list", text: "建立拍攝清單", done: false },
        { id: "review", text: "分享前核對重要資料", done: false },
      ] },
    });
    render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "reply-user-1", message: "請整理拍攝清單。", stepId: "shot-list" }}/>);
    fireEvent.click(screen.getByRole("button", { name: "標記為完成" }));
    expect(client.current("thread-a")?.steps[1].done).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "復原完成" }));
    expect(client.current("thread-a")?.steps[1].done).toBe(false);
    expect(screen.queryByRole("button", { name: "復原完成" })).toBeNull();
    expect(screen.getByRole("region", { name: "計劃步驟回覆" })).toHaveTextContent("建立拍攝清單");
    fireEvent.click(screen.getByRole("button", { name: "標記為完成" }));
    fireEvent.click(screen.getAllByRole("checkbox")[2]);
    fireEvent.click(screen.getByRole("button", { name: "復原完成" }));
    expect(client.current("thread-a")?.steps[1].done).toBe(true);
    expect(client.current("thread-a")?.steps[2].done).toBe(false);
    expect(screen.queryByRole("button", { name: "復原完成" })).toBeNull();
  });

  it("ignores ordinary replies, edited step wording and outdated campaigns", async () => {
    const client = createReviewCampaignPlanClient();
    const current = context();
    const saved = await client.save({
      threadId: "thread-a", brandId: null, expectedRevision: 0, reference: reference(current),
      draft: { steps: [{ id: "shot-list", text: "建立拍攝清單", done: false }] },
    });
    const request = suggestCampaignNextRequest(saved.steps[0], "zh", current.deadline);
    const view = render(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "ordinary", message: "幫我建立拍攝清單" }}/>);
    expect(screen.queryByRole("region", { name: "計劃步驟回覆" })).toBeNull();
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "marker", message: request }}/>);
    expect(screen.getByRole("region", { name: "計劃步驟回覆" })).toHaveTextContent("建立拍攝清單");
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "unlinked", message: request, stepId: null }}/>);
    expect(screen.queryByRole("region", { name: "計劃步驟回覆" })).toBeNull();
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={current}
      pendingReply={{ id: "edited", message: request.replace("建立拍攝清單", "整理拍攝清單") }}/>);
    expect(screen.queryByRole("region", { name: "計劃步驟回覆" })).toBeNull();
    const updated = context({ revision: 2, updatedAt: "2026-12-18T01:00:00Z", title: "週末早午餐及試飲" });
    view.rerender(<CampaignPlanCard client={client} threadId="thread-a" brandId={null} campaign={updated}
      pendingReply={{ id: "reply-user-1", message: request }}/>);
    expect(screen.queryByRole("region", { name: "計劃步驟回覆" })).toBeNull();
  });

  it("renders English controls and starter copy", () => {
    language.lang = "en";
    const client = createReviewCampaignPlanClient();
    const english = createCampaignContext({
      scope: "creator-studio", id: "campaign-english", revision: 1, updatedAt: "2026-12-18T00:00:00Z",
      title: "Weekend brunch", objective: "Bring nearby students in", audience: "Students",
      channels: ["Instagram", "Reels"], deliverables: ["Caption", "Shot list"], keyFacts: [], deadline: null,
    });
    render(<CampaignPlanCard client={client} threadId="thread-en" brandId={null} campaign={english}/>);
    expect(screen.getByRole("region", { name: "Campaign plan suggestion" })).toHaveTextContent("3 suggested steps");
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));
    expect(screen.getByRole("heading", { name: "Your campaign plan" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Step 1" })).toHaveValue("Draft the caption");
    expect(screen.getByRole("button", { name: "Move step 2 up" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm plan" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Confirm plan" }));
    fireEvent.click(screen.getByRole("button", { name: "View plan" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Draft the caption" }));
    expect(screen.getByRole("group", { name: "Next-step suggestion" })).toHaveTextContent("Create the shot list");
    fireEvent.click(screen.getByRole("button", { name: "Review request" }));
    expect(screen.getByLabelText("Message for this step")).toHaveValue(
      "Help me with the next campaign step: “Create the shot list”. "
      + "Use the confirmed campaign context and ask for any missing details first.",
    );
    expect(screen.getByRole("button", { name: "Add to chat" })).toBeVisible();
  });
});
