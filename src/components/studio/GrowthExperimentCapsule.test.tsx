import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { createReviewGrowthExperimentClient } from "@/studio-review/growthExperiment";
import { GrowthExperimentCapsule } from "./GrowthExperimentCapsule";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
beforeEach(() => { cleanup(); state.lang = "zh"; });

async function openCapsule(client = createReviewGrowthExperimentClient(), brandId: string | null = null) {
  const overview = createSampleGrowthOverview();
  render(<GrowthExperimentCapsule overview={overview} client={client} brandId={brandId}/>);
  const toggle = await screen.findByRole("button", { name: /下一個小實驗/ });
  fireEvent.click(toggle);
  return { client, toggle, overview };
}

describe("GrowthExperimentCapsule", () => {
  it("starts as one compact suggestion and reveals editable details only on request", async () => {
    const overview = createSampleGrowthOverview();
    render(<GrowthExperimentCapsule overview={overview} client={createReviewGrowthExperimentClient()} brandId={null}/>);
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
    expect(screen.getByRole("radio", { name: /回答一個真實受眾問題/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/流程目標/)).toBeVisible();
  });

  it("lets the creator choose and edit a different suggestion without mutating it until confirm", async () => {
    const { client } = await openCapsule();
    fireEvent.click(screen.getByRole("radio", { name: /回答一個真實受眾問題/ }));
    const editor = screen.getByRole("textbox", { name: "實驗內容" });
    expect((editor as HTMLTextAreaElement).value).toContain("打開最高互動近期貼文嘅留言");
    expect(screen.getByText(/近期 8 篇貼文，中位數 83/)).toBeVisible();
    fireEvent.change(editor, { target: { value: "  用自己拍嘅片段回答其中一條真實問題。  " } });
    expect(editor).toHaveValue("  用自己拍嘅片段回答其中一條真實問題。  ");
    expect((await client.read(null)).active).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "確認實驗" }));
    expect(await screen.findByText("追蹤中")).toBeVisible();
    expect(screen.getAllByText("回答一個真實受眾問題").length).toBeGreaterThan(0);
    expect(screen.getByText("用自己拍嘅片段回答其中一條真實問題。")).toBeVisible();
    expect((await client.read(null)).active).toMatchObject({ goal: "answer_question", action: "用自己拍嘅片段回答其中一條真實問題。" });
    expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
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
    expect((await client.read(null)).history[0]).toMatchObject({ outcome: "better", status: "completed" });
    expect(screen.getByRole("textbox", { name: "實驗內容" })).toBeVisible();
    expect(screen.getByRole("radio", { name: /建議先試 先處理一項審核修改/ })).toHaveAttribute("aria-checked", "true");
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

  it("supports English labels and outcome wording", async () => {
    state.lang = "en";
    const client = createReviewGrowthExperimentClient();
    render(<GrowthExperimentCapsule overview={createSampleGrowthOverview()} client={client} brandId="brand-a"/>);
    const toggle = await screen.findByRole("button", { name: /Next small experiment/ });
    fireEvent.click(toggle);
    expect(screen.getByRole("radio", { name: /Address one requested change/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Confirm experiment" }));
    expect(await screen.findByText("Tracking")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    fireEvent.click(screen.getByRole("button", { name: "About the same" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Result recorded · About the same");
  });
});