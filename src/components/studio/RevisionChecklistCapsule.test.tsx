import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { createReviewRevisionChecklistClient } from "@/studio-review/revisionChecklist";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import type { RevisionChecklistClient } from "@/lib/studio/revisionChecklist";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
import { RevisionChecklistCapsule } from "./RevisionChecklistCapsule";

beforeEach(() => { cleanup(); state.lang = "zh"; });

describe("RevisionChecklistCapsule", () => {
  it("starts compact, expands the reviewer requests and keeps checked progress across mounts", async () => {
    const client = createReviewRevisionChecklistClient();
    const overview = createSampleGrowthOverview();
    const ask = vi.fn();
    const view = render(<RevisionChecklistCapsule overview={overview} client={client} brandId={null} onAsk={ask}/>);
    const toggle = await screen.findByRole("button", { name: /重新提交前核對/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("已核對 0/2 項修改");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "New drink opening · Reel" })).toBeVisible();
    expect(screen.getByText(/第 2 輪/)).toHaveTextContent("回覆期限 2026-12-22");
    expect(screen.getByText(/只供預覽，唔會代你重新提交/)).toBeVisible();
    const first = screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" });
    expect(first).not.toBeChecked();
    expect(screen.getAllByText("必須")).toHaveLength(2);
    fireEvent.click(first);
    await waitFor(() => expect(toggle).toHaveTextContent("已核對 1/2 項修改"));
    expect(first).toBeChecked();
    expect(ask).not.toHaveBeenCalled();
    view.unmount();
    render(<RevisionChecklistCapsule overview={overview} client={client} brandId={null} onAsk={vi.fn()}/>);
    const restored = await screen.findByRole("button", { name: /重新提交前核對/ });
    expect(restored).toHaveTextContent("已核對 1/2 項修改");
    fireEvent.click(restored);
    expect(screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" })).toBeChecked();
  });

  it("asks Studio for help with one change and stays open when insertion is refused", async () => {
    const ask = vi.fn<(prompt: string) => boolean>(() => false);
    render(<RevisionChecklistCapsule overview={createSampleGrowthOverview()} client={createReviewRevisionChecklistClient()} brandId={null} onAsk={ask}/>);
    const toggle = await screen.findByRole("button", { name: /重新提交前核對/ });
    fireEvent.click(toggle);
    const second = screen.getAllByRole("listitem")[1];
    fireEvent.click(within(second).getByRole("button", { name: "請 Studio 幫我" }));
    expect(ask).toHaveBeenCalledTimes(1);
    const prompt = String(ask.mock.calls[0][0]);
    expect(prompt).toContain("請幫我處理一項品牌審核指出嘅修改");
    expect(prompt).toContain("工作項目：New drink opening · Reel");
    expect(prompt).toContain("修改項目（必須）：在最後行動邀請前展示完整產品。");
    expect(prompt).toContain("唔好自行加入優惠、價格、資歷或效果承諾");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: "在最後行動邀請前展示完整產品。" })).not.toBeChecked();
  });

  it("collapses after an accepted handoff and supports English optional wording", async () => {
    state.lang = "en";
    const base = createSampleGrowthOverview();
    const first = base.feedback.revisions[0].changes[0];
    const overview: CreatorGrowthOverview = {
      ...base,
      feedback: { ...base.feedback, revisions: [{ ...base.feedback.revisions[0], changes: [{ ...first, text: "Add clear on-screen captions.", required: false, position: 0 }] }] },
    };
    const ask = vi.fn<(prompt: string) => boolean>(() => true);
    render(<RevisionChecklistCapsule overview={overview} client={createReviewRevisionChecklistClient()} brandId={null} onAsk={ask}/>);
    const toggle = await screen.findByRole("button", { name: /Before you resubmit/ });
    expect(toggle).toHaveTextContent("0 of 1 change checked");
    fireEvent.click(toggle);
    expect(screen.getByText("Optional")).toBeVisible();
    expect(screen.getByText(/reply by 2026-12-22/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ask Studio for help" }));
    expect(ask.mock.calls[0][0]).toContain("Requested change (optional): Add clear on-screen captions.");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("handles load and save failures without changing a creator's check", async () => {
    const failingRead: RevisionChecklistClient = {
      read: async () => { throw new Error("offline"); },
      setChecked: async () => [],
    };
    const firstView = render(<RevisionChecklistCapsule overview={createSampleGrowthOverview()} client={failingRead} brandId={null} onAsk={vi.fn()}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("暫時未能載入審核清單");
    firstView.unmount();
    const failingSave: RevisionChecklistClient = {
      read: async () => [],
      setChecked: async () => { throw new Error("offline"); },
    };
    render(<RevisionChecklistCapsule overview={createSampleGrowthOverview()} client={failingSave} brandId={null} onAsk={vi.fn()}/>);
    fireEvent.click(await screen.findByRole("button", { name: /重新提交前核對/ }));
    const box = screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" });
    fireEvent.click(box);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("未能儲存核對狀態"));
    expect(box).not.toBeChecked();
  });

  it("renders nothing when there is no active review request", () => {
    const base = createSampleGrowthOverview();
    const overview: CreatorGrowthOverview = { ...base, feedback: { ...base.feedback, revisions: [] } };
    const { container } = render(<RevisionChecklistCapsule overview={overview} client={createReviewRevisionChecklistClient()} brandId={null} onAsk={vi.fn()}/>);
    expect(container).toBeEmptyDOMElement();
  });

  it("uses the thread placement while keeping the same reviewer checklist and handoff", async () => {
    const ask = vi.fn();
    const { container } = render(<RevisionChecklistCapsule overview={createSampleGrowthOverview()} client={createReviewRevisionChecklistClient()} brandId={null} onAsk={ask} placement="thread"/>);
    const toggle = await screen.findByRole("button", { name: /重新提交前核對/ });
    expect(container.firstChild).toHaveClass("cs-chk-thread");
    fireEvent.click(toggle);
    expect(screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" })).toBeVisible();
    fireEvent.click(within(screen.getAllByRole("listitem")[0]).getByRole("button", { name: "請 Studio 幫我" }));
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
