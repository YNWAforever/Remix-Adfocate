import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StudioPlan } from "@/lib/studio/skillPlan";
import { SavedPlanReceipt, SkillPlanCard } from "./SkillPlanCard";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", t: (key: string) => key }) }));

const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

function installClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return writeText;
}

const plan: StudioPlan = {
  schemaVersion: 1,
  token: "review-plan-test",
  executionRequestId: "review-run-test",
  intent: "查看指定資料，然後草擬文案方向。",
  contextVersion: "review:1",
  locale: "zh-HK",
  expiresAt: "2026-12-15T08:00:00Z",
  steps: [
    { id: "lookup-missions", title: "查看公開任務", detail: "讀取任務資料", kind: "lookup", skillId: "get_my_missions", selected: true },
    { id: "lookup-trends", title: "查看內容趨勢", detail: "已連接技能", kind: "lookup", skillId: "mcp__trends__content", selected: true },
    { id: "creative-draft", title: "草擬文案方向", detail: "在回覆中創作", kind: "creative", selected: true },
  ],
};

describe("SkillPlanCard", () => {
  it("moves focus from the proposed plan heading to the optional instruction field", async () => {
    render(<SkillPlanCard plan={plan} phase="preview" onRun={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    const heading = screen.getByRole("heading", { name: "建議計劃" });
    expect(heading).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "加入指示" }));
    const instruction = screen.getByRole("textbox", { name: "補充指示（可省略）" });
    await waitFor(() => expect(instruction).toHaveFocus());
    expect(instruction).toHaveAttribute("aria-describedby", "plan-instruction-count-review-plan-test");
    expect(screen.getByText("0 / 300")).toHaveAttribute("id", "plan-instruction-count-review-plan-test");
  });

  it("focuses a replacement plan heading without stealing focus for its retained instruction", () => {
    render(<SkillPlanCard plan={plan} phase="preview" instruction="保持親切簡短。" onRun={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("heading", { name: "建議計劃" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "補充指示（可省略）" })).toHaveValue("保持親切簡短。");
    expect(screen.getByRole("textbox", { name: "補充指示（可省略）" })).not.toHaveFocus();
  });

  it("lets creators remove a step, add an instruction and confirm the remaining plan", () => {
    const onRun = vi.fn();
    render(<SkillPlanCard plan={plan} phase="preview" onRun={onRun} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("heading", { name: "建議計劃" })).toBeVisible();
    expect(screen.getByText("3 個步驟")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "查看公開任務" }));
    expect(screen.getByRole("button", { name: "執行 2 個步驟" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "加入指示" }));
    fireEvent.change(screen.getByRole("textbox", { name: "補充指示（可省略）" }), { target: { value: "  保持親切簡短。  " } });
    fireEvent.click(screen.getByRole("button", { name: "執行 2 個步驟" }));
    expect(onRun).toHaveBeenCalledWith(["lookup-trends", "creative-draft"], "保持親切簡短。");
  });

  it("blocks Run when every step is deselected", () => {
    render(<SkillPlanCard plan={plan} phase="preview" onRun={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    for (const label of ["查看公開任務", "查看內容趨勢", "草擬文案方向"]) fireEvent.click(screen.getByRole("checkbox", { name: label }));
    expect(screen.getByRole("button", { name: "執行 0 個步驟" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("請至少選一個步驟。");
  });

  it("announces running and renders exact completed, unavailable and skipped receipts", async () => {
    const writeText = installClipboard();
    const view = render(<SkillPlanCard plan={plan} phase="running" onRun={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("heading", { name: "正在執行計劃" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("正在執行計劃…");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    const onDismiss = vi.fn();
    view.rerender(<SkillPlanCard plan={plan} phase="complete" onRun={vi.fn()} onCancel={vi.fn()} onDismiss={onDismiss}
      results={[
        { stepId: "lookup-missions", status: "completed" },
        { stepId: "lookup-trends", status: "unavailable", note: "示例中的已連接技能暫時不可用" },
        { stepId: "creative-draft", status: "skipped" },
      ]}/>);
    expect(screen.getByRole("heading", { name: "計劃完成" })).toHaveFocus();
    expect(screen.getByText("1 / 2 步完成")).toBeVisible();
    fireEvent.click(screen.getByText("查看詳情"));
    const steps = screen.getAllByRole("listitem");
    expect(within(steps[0]).getByText("已完成")).toBeVisible();
    expect(within(steps[1]).getByText("不可用")).toBeVisible();
    expect(within(steps[1]).getByText("示例中的已連接技能暫時不可用")).toBeVisible();
    expect(within(steps[2]).getByText("已略過")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "複製計劃清單" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("1. [已完成] 查看公開任務")));
    expect(writeText.mock.calls[0][0]).toContain("3. [已略過] 草擬文案方向");
    expect(screen.getByText("已複製")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "知道了" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps the preview open after an execution error and offers cancel", () => {
    const onCancel = vi.fn();
    render(<SkillPlanCard plan={plan} phase="preview" error="未能執行這個計劃，請再試一次。" onRun={vi.fn()} onCancel={onCancel} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("未能執行這個計劃");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("replaces Run with Plan again when a stale plan needs recovery", () => {
    const onReplan = vi.fn();
    const onCancel = vi.fn();
    const view = render(<SkillPlanCard plan={plan} phase="preview" error="這個計劃已失效。" requiresReplan
      onRun={vi.fn()} onReplan={onReplan} onCancel={onCancel} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("這個計劃已失效");
    expect(screen.queryByRole("button", { name: "執行 3 個步驟" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "查看公開任務" })).toBeDisabled();
    const replan = screen.getByRole("button", { name: "重新準備計劃" });
    expect(replan).toBeEnabled();
    fireEvent.click(replan);
    expect(onReplan).toHaveBeenCalledTimes(1);

    view.rerender(<SkillPlanCard plan={plan} phase="preview" error="" requiresReplan replanning
      onRun={vi.fn()} onReplan={onReplan} onCancel={onCancel} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("button", { name: /正在重新準備/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("正在重新準備計劃…");
  });

  it("offers Review remaining work only when lookups are left unavailable or blocked", () => {
    const onReplan = vi.fn();
    const view = render(<SkillPlanCard plan={plan} phase="complete" results={[
      { stepId: "lookup-missions", status: "completed" },
      { stepId: "lookup-trends", status: "unavailable", note: "Temporarily unavailable." },
      { stepId: "creative-draft", status: "completed" },
    ]} onRun={vi.fn()} onReplan={onReplan} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    const review = screen.getByRole("button", { name: "檢視餘下步驟" });
    expect(review).toBeEnabled();
    fireEvent.click(review);
    expect(onReplan).toHaveBeenCalledTimes(1);

    view.rerender(<SkillPlanCard plan={plan} phase="complete" replanning results={[
      { stepId: "lookup-missions", status: "completed" },
      { stepId: "lookup-trends", status: "unavailable" },
      { stepId: "creative-draft", status: "completed" },
    ]} onRun={vi.fn()} onReplan={onReplan} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    expect(screen.getByRole("button", { name: /正在準備新計劃/ })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("正在重新準備計劃…");

    view.rerender(<SkillPlanCard plan={plan} phase="complete" results={[
      { stepId: "lookup-missions", status: "completed" },
      { stepId: "lookup-trends", status: "skipped" },
      { stepId: "creative-draft", status: "completed" },
    ]} onRun={vi.fn()} onReplan={onReplan} onCancel={vi.fn()} onDismiss={vi.fn()}/>);
    expect(screen.queryByRole("button", { name: "檢視餘下步驟" })).toBeNull();
  });

  it("renders a saved completed plan receipt with exact step outcomes", async () => {
    const writeText = installClipboard();
    render(<SavedPlanReceipt receipt={{
      intent: "查看積分，然後草擬文案。",
      locale: "zh-HK",
      steps: [
        { id: "step-1", title: "查看積分餘額", detail: "讀取積分", kind: "lookup", status: "completed" },
        { id: "step-2", title: "查看內容趨勢", detail: "已連接技能", kind: "lookup", status: "unavailable", note: "技能暫時不可用" },
        { id: "step-3", title: "草擬文案方向", detail: "創作內容", kind: "creative", status: "skipped" },
      ],
    }}/>);
    const receipt = screen.getByRole("region", { name: "已完成計劃" });
    expect(within(receipt).getByRole("heading", { name: "計劃完成" })).toBeVisible();
    expect(within(receipt).getByText("1 / 2 步完成")).toBeVisible();
    fireEvent.click(within(receipt).getByText("查看步驟"));
    const steps = within(receipt).getAllByRole("listitem");
    expect(within(steps[0]).getByText("已完成")).toBeVisible();
    expect(within(steps[1]).getByText("不可用")).toBeVisible();
    expect(within(steps[1]).getByText("技能暫時不可用")).toBeVisible();
    expect(within(steps[2]).getByText("已略過")).toBeVisible();
    fireEvent.click(within(receipt).getByRole("button", { name: "複製計劃清單" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("2. [不可用] 查看內容趨勢")));
    expect(writeText.mock.calls[0][0]).toContain("技能暫時不可用");
    expect(writeText.mock.calls[0][0]).not.toMatch(/get_my_|mcp__|skillId/i);
  });

  it("recovers remaining lookup work from a saved receipt and keeps the action busy while preparing", () => {
    const onRecover = vi.fn();
    const receipt = {
      intent: "查看積分與內容趨勢，然後草擬文案。",
      locale: "zh-HK" as const,
      recoveryRef: "opaque-recovery-reference",
      steps: [
        { id: "step-1", title: "查看積分餘額", detail: "讀取積分", kind: "lookup" as const, status: "completed" as const },
        { id: "step-2", title: "查看內容趨勢", detail: "已連接技能", kind: "lookup" as const, status: "unavailable" as const },
        { id: "step-3", title: "草擬文案方向", detail: "創作內容", kind: "creative" as const, status: "completed" as const },
      ],
    };
    const view = render(<SavedPlanReceipt receipt={receipt} onRecover={onRecover}/>);
    const review = screen.getByRole("button", { name: "檢視餘下步驟" });
    expect(review).toBeEnabled();
    fireEvent.click(review);
    expect(onRecover).toHaveBeenCalledTimes(1);
    view.rerender(<SavedPlanReceipt receipt={receipt} onRecover={onRecover} recovering/>);
    expect(screen.getByRole("button", { name: /正在準備新計劃/ })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("正在重新準備計劃…");
    view.rerender(<SavedPlanReceipt receipt={{ ...receipt, recoveryRef: undefined }} onRecover={onRecover}/>);
    expect(screen.queryByRole("button", { name: "檢視餘下步驟" })).not.toBeInTheDocument();
  });
});
