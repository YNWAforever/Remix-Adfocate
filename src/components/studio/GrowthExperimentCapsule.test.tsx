import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { createReviewGrowthExperimentClient } from "@/studio-review/growthExperiment";
import { createReviewMemoryClient } from "@/studio-review/memory";
import { ApiError } from "@/lib/api";
import type { MemoryHubClient } from "@/lib/studio/memory";
import { GrowthExperimentCapsule } from "./GrowthExperimentCapsule";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
beforeEach(() => { cleanup(); state.lang = "zh"; });

async function openCapsule(client = createReviewGrowthExperimentClient(), brandId: string | null = null, memory?: MemoryHubClient) {
  const overview = createSampleGrowthOverview();
  const ask = vi.fn();
  render(<GrowthExperimentCapsule overview={overview} client={client} brandId={brandId} onAsk={ask} memory={memory}/>);
  const toggle = await screen.findByRole("button", { name: /下一個小實驗/ });
  fireEvent.click(toggle);
  return { client, toggle, overview, ask };
}

describe("GrowthExperimentCapsule", () => {
  it("starts as one compact suggestion and reveals editable details only on request", async () => {
    const overview = createSampleGrowthOverview();
    render(<GrowthExperimentCapsule overview={overview} client={createReviewGrowthExperimentClient()} brandId={null} onAsk={vi.fn()}/>);
    expect(screen.getByRole("status")).toHaveTextContent("正在整理下一個小實驗");
    const toggle = await screen.findByRole("button", { name: /先處理一項審核修改/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const editor = screen.getByRole("textbox", { name: "實驗內容" });
    expect((editor as HTMLTextAreaElement).value).toContain("New drink opening · Reel");
    expect((editor as HTMLTextAreaElement).value).toContain("清楚標明付費合作關係");
    expect((editor as HTMLTextAreaElement).value).not.toContain(".。");
    expect(screen.getByRole("radio", { name: /先處理一項審核修改/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /測試近期升幅可否延續/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/流程目標/)).toBeVisible();
  });

  it("lets the creator choose and edit a different suggestion without mutating it until confirm", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("radio", { name: /測試近期升幅可否延續/ }));
    const editor = screen.getByRole("textbox", { name: "實驗內容" });
    expect((editor as HTMLTextAreaElement).value).toContain("用同最近三篇相近嘅格式同主題再發佈一篇貼文");
    expect(screen.getByText(/最近 3 篇嘅中位數係 114 次互動，之前 3 篇係 82 次/)).toBeVisible();
    fireEvent.change(editor, { target: { value: "  再發一條同近期風格相近嘅咖啡貼文並核對互動。  " } });
    expect(editor).toHaveValue("  再發一條同近期風格相近嘅咖啡貼文並核對互動。  ");
    expect((await client.read(null)).active).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    expect(screen.getAllByText("測試近期升幅可否延續").length).toBeGreaterThan(0);
    expect(screen.getByText("再發一條同近期風格相近嘅咖啡貼文並核對互動。")).toBeVisible();
    expect((await client.read(null)).active).toMatchObject({ goal: "comparison_follow_up", action: "再發一條同近期風格相近嘅咖啡貼文並核對互動。" });
    expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
  });

  it("hands a confirmed experiment to Studio as an editable request and collapses without recording an outcome", async () => {
    const { client, ask, toggle } = await openCapsule();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "請 Studio 幫我" }));
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "false"));
    expect(ask).toHaveBeenCalledTimes(1);
    const prompt = String(ask.mock.calls[0][0]);
    expect(prompt).toContain("建議我而家可以做嘅一個小步驟");
    expect(prompt).toContain("實驗：更新「New drink opening · Reel」");
    expect(prompt).toContain("比較方法：下一次提交已逐項處理");
    expect(prompt).toContain("起點：第 2 輪有 2 項修改");
    expect(prompt).toContain("檢查提示：");
    const state = await client.read(null);
    expect(state.active).toMatchObject({ goal: "reviewer_change", status: "active" });
    expect(state.history).toEqual([]);
  });

  it("keeps the confirmed experiment open when the composer refuses the handoff", async () => {
    const client = createReviewGrowthExperimentClient();
    const ask = vi.fn(() => false);
    render(<GrowthExperimentCapsule overview={createSampleGrowthOverview()} client={client} brandId={null} onAsk={ask}/>);
    fireEvent.click(await screen.findByRole("button", { name: /下一個小實驗/ }));
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    await screen.findByText("追蹤中");
    const activeToggle = screen.getByRole("button", { name: /進行中的實驗/ });
    expect(activeToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "請 Studio 幫我" }));
    expect(activeToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("追蹤中")).toBeVisible();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(await client.read(null)).toMatchObject({ active: { status: "active" }, history: [] });
  });

  it("records an explicit outcome, keeps it in history and offers a new experiment", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    const active = (await client.read(null)).active!;
    expect(active).toMatchObject({ goal: "reviewer_change", status: "active" });
    fireEvent.click(await screen.findByRole("button", { name: "記錄結果" }));
    expect(screen.getByText("試完之後，結果同之前點比？")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已記錄結果 · 好咗 · 先處理一項審核修改");
    expect((await client.read(null)).active).toBeNull();
    expect((await client.read(null)).history[0]).toMatchObject({ outcome: "better", status: "completed", reflection: null });
    expect(screen.getByRole("textbox", { name: "實驗內容" })).toBeVisible();
    expect(screen.getByRole("radio", { name: /建議先試 先處理一項審核修改/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "復原結果" })).toBeVisible();
  });

  it("stores an optional reflection with the recorded outcome and displays it", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "記錄結果" }));
    const note = screen.getByRole("textbox", { name: "你留意到咩？（可選）" });
    expect(note).toHaveValue("");
    fireEvent.change(note, { target: { value: "  多咗人問產品詳情。  " } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已記錄結果 · 好咗 · 先處理一項審核修改");
    expect(screen.getByText("多咗人問產品詳情。")).toBeVisible();
    expect((await client.read(null)).history[0].reflection).toBe("多咗人問產品詳情。");
  });

  it("saves the latest reflection explicitly to brand memory and keeps it after outcome undo", async () => {
    const memory = createReviewMemoryClient();
    await openCapsule(createReviewGrowthExperimentClient(), null, memory);
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "受眾喜歡手沖咖啡示範。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗"));
    fireEvent.click(screen.getByRole("button", { name: "記住這個發現" }));
    expect(await screen.findByText("已加入品牌記憶")).toBeVisible();
    expect((await memory.list(null)).memories.some(memory => memory.text === "受眾喜歡手沖咖啡示範。" && memory.category === "audience" && memory.sourceKind === "manual")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("結果已復原，實驗繼續追蹤。"));
    expect((await memory.list(null)).memories.some(memory => memory.text === "受眾喜歡手沖咖啡示範。")).toBe(true);
  });

  it("retries a failed reflection memory save with the same request id", async () => {
    const base = createReviewMemoryClient();
    let fails = true;
    const create = vi.fn(async (input: Parameters<typeof base.create>[0]) => {
      if (fails) { fails = false; throw new Error("temporary"); }
      return base.create(input);
    });
    await openCapsule(createReviewGrowthExperimentClient(), null, { ...base, create });
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "有觀眾問手沖步驟。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗"));
    fireEvent.click(screen.getByRole("button", { name: "記住這個發現" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("結果仍然保留");
    expect(screen.getByRole("button", { name: "再試一次" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "再試一次" }));
    expect(await screen.findByText("已加入品牌記憶")).toBeVisible();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].requestId).toBe(create.mock.calls[1][0].requestId);
    expect(create.mock.calls[0][0]).toMatchObject({ brandId: null, sourceKind: "manual", text: "有觀眾問手沖步驟。" });
  });

  it("shows an existing memory instead of saving a duplicate reflection", async () => {
    const memory = createReviewMemoryClient();
    await memory.create({ requestId: "seed-reflection", brandId: null, text: "已有觀察。", category: "preference", sourceKind: "manual" });
    await openCapsule(createReviewGrowthExperimentClient(), null, memory);
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "已有觀察。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗"));
    fireEvent.click(screen.getByRole("button", { name: "記住這個發現" }));
    expect(await screen.findByText("已在品牌記憶")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗");
  });

  it("explains when brand memory is full and keeps the reflection result", async () => {
    const base = createReviewMemoryClient();
    const memory: MemoryHubClient = { ...base, create: async () => { throw new ApiError(409, "MEMORY_LIMIT", "Memory limit reached"); } };
    await openCapsule(createReviewGrowthExperimentClient(), null, memory);
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "新觀察。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗"));
    fireEvent.click(screen.getByRole("button", { name: "記住這個發現" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("品牌記憶已滿");
    expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗");
    expect(screen.getByRole("button", { name: "記住這個發現" })).toBeVisible();
  });

  it("undoes the latest recorded outcome and restores the active experiment", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    const active = (await client.read(null)).active!;
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "多咗人問產品詳情。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已記錄結果 · 好咗");
    fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("結果已復原，實驗繼續追蹤。"));
    expect(screen.getByText("追蹤中")).toBeVisible();
    const restored = await client.read(null);
    expect(restored.active).toMatchObject({ id: active.id, status: "active", outcome: null, completedAt: null, reflection: null });
    expect(restored.history).toEqual([]);
    expect(screen.getByRole("button", { name: "記錄結果" })).toBeVisible();
  });

  it("keeps past completed experiments compactly visible after a newer outcome", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "第一次觀察" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已記錄結果 · 好咗");
    fireEvent.click(screen.getByRole("radio", { name: /測試近期升幅可否延續/ }));
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "第二次觀察" } });
    fireEvent.click(screen.getByRole("button", { name: "差不多" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 差不多 · 測試近期升幅可否延續"));
    const past = screen.getByRole("region", { name: "過去實驗" });
    expect(within(past).getByText("先處理一項審核修改")).toBeVisible();
    expect(within(past).getByText("好咗")).toBeVisible();
    expect(within(past).getByText("第一次觀察")).toBeVisible();
    expect(past).not.toHaveTextContent("第二次觀察");
    expect((await client.read(null)).history).toHaveLength(2);
  });

  it("keeps a recorded outcome when undo fails and retries the same result", async () => {
    const base = createReviewGrowthExperimentClient();
    let fails = true;
    const undoComplete = vi.fn(async (input: Parameters<typeof base.undoComplete>[0]) => {
      if (fails) { fails = false; throw new Error("temporary"); }
      return base.undoComplete(input);
    });
    await openCapsule({ ...base, undoComplete });
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已記錄結果 · 好咗");
    fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("之前嘅記錄仍然保留");
    expect((await base.read(null)).history).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("結果已復原，實驗繼續追蹤。"));
    expect(undoComplete).toHaveBeenCalledTimes(2);
  });

  it("retains an edited action after a failed confirmation and retries with the same request id", async () => {
    const base = createReviewGrowthExperimentClient();
    let fails = true;
    const confirm = vi.fn(async (input: Parameters<typeof base.confirm>[0]) => {
      if (fails) { fails = false; throw new Error("temporary"); }
      return base.confirm(input);
    });
    const client = { ...base, confirm };
    await openCapsule(client);
    const editor = screen.getByRole("textbox", { name: "實驗內容" });
    fireEvent.change(editor, { target: { value: "保留呢個修改，然後再確認。" } });
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("你嘅修改仍然保留");
    expect(editor).toHaveValue("保留呢個修改，然後再確認。");
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[0][0].requestId).toBe(confirm.mock.calls[1][0].requestId);
    expect(await screen.findByText("追蹤中")).toBeVisible();
  });

  it("stays absent in a thread when no experiment is active or just recorded", async () => {
    const client = createReviewGrowthExperimentClient();
    const read = vi.spyOn(client, "read");
    const { container } = render(<GrowthExperimentCapsule overview={createSampleGrowthOverview()} client={client} brandId={null} onAsk={vi.fn()} placement="thread"/>);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("shows only the active experiment in a thread and records and undoes it in place", async () => {
    const client = createReviewGrowthExperimentClient();
    const draft = {
      goal: "answer_question" as const, title: "回答一個真實受眾問題", action: "用自己拍嘅片段回答一個真實問題。",
      measure: "比較留言同近期中位數。", baseline: "近期 8 篇貼文，中位數 83 次互動。", checkGuidance: "發佈後三日再檢查。",
    };
    await client.confirm({ brandId: null, requestId: "thread-experiment", draft });
    render(<GrowthExperimentCapsule overview={createSampleGrowthOverview()} client={client} brandId={null} onAsk={vi.fn()} placement="thread"/>);
    const toggle = await screen.findByRole("button", { name: /進行中的實驗/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByText(draft.action)).toBeVisible();
    expect(screen.queryByRole("radio", { name: /建議先試/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "多咗人問產品詳情。" } });
    fireEvent.click(screen.getByRole("button", { name: "好咗" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗 · 回答一個真實受眾問題"));
    expect(screen.getByText("多咗人問產品詳情。")).toBeVisible();
    expect(screen.getByRole("button", { name: "復原結果" })).toBeVisible();
    expect(screen.queryByRole("radio", { name: /建議先試/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
    expect(screen.getByRole("button", { name: /已記錄結果/ })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("結果已復原，實驗繼續追蹤。"));
    expect(screen.getByText(draft.action)).toBeVisible();
  });

  it("supports English labels and outcome wording", async () => {
    state.lang = "en";
    const client = createReviewGrowthExperimentClient();
    render(<GrowthExperimentCapsule overview={createSampleGrowthOverview()} client={client} brandId="brand-a" onAsk={vi.fn()}/>);
    const toggle = await screen.findByRole("button", { name: /Next small experiment/ });
    fireEvent.click(toggle);
    expect(screen.getByRole("radio", { name: /Address one requested change/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Confirm experiment" }));
    expect(await screen.findByText("Tracking")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    expect(screen.getByRole("textbox", { name: "What did you notice? (optional)" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "About the same" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Result recorded · About the same");
    expect(screen.getByRole("button", { name: "Undo result" })).toBeVisible();
  });
});
