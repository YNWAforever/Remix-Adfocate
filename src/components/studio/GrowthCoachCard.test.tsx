import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { buildCreatorGrowthOverview, growthCoachCopy } from "@/lib/studio/growthCoach";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
import { GrowthCoachCard, GrowthCoachStateCard } from "./GrowthCoachCard";

beforeEach(() => { cleanup(); state.lang = "zh"; });

describe("GrowthCoachCard", () => {
  it("shows the evidence-backed results and asks the matching editable question", () => {
    const overview = createSampleGrowthOverview();
    const ask = vi.fn();
    render(<GrowthCoachCard overview={overview} onAsk={ask}/>);
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(region).toHaveTextContent("示例資料");
    expect(region).toHaveTextContent("最近內容表現");
    expect(region).toHaveTextContent("186 次讚好及留言");
    expect(region).toHaveTextContent("品牌任務評語");
    expect(region).toHaveTextContent("再次提交前要先處理 2 項修改");
    expect(region).toHaveTextContent("New drink opening · Reel");
    expect(region).toHaveTextContent("品牌合作準備");
    expect(region).toHaveTextContent("已完成 3/4 項品牌合作準備");
    expect(region).toHaveTextContent("趨勢與關鍵字");
    expect(region).toHaveTextContent("香港有 3 個相符訊號");
    const copy = growthCoachCopy(overview, "zh-HK");
    fireEvent.click(screen.getByRole("button", { name: /最近內容表現/ }));
    fireEvent.click(screen.getByRole("button", { name: /品牌任務評語/ }));
    fireEvent.click(screen.getByRole("button", { name: /品牌合作準備/ }));
    fireEvent.click(screen.getByRole("button", { name: /趨勢與關鍵字/ }));
    expect(ask.mock.calls.map(call => call[0])).toEqual([copy.performance.prompt, copy.feedback.prompt, copy.sponsor.prompt, copy.signals.prompt]);
  });

  it("uses English labels and actions when the interface is English", () => {
    state.lang = "en";
    const overview = createSampleGrowthOverview();
    const ask = vi.fn();
    render(<GrowthCoachCard overview={overview} onAsk={ask}/>);
    expect(screen.getByRole("region", { name: "Your growth snapshot" })).toHaveTextContent("Sample data");
    expect(screen.getByRole("region", { name: "Your growth snapshot" })).toHaveTextContent("2 requested changes before resubmitting");
    fireEvent.click(screen.getByRole("button", { name: /Recent performance/ }));
    expect(ask).toHaveBeenLastCalledWith("What's working in my recent content?");
    fireEvent.click(screen.getByRole("button", { name: /Trends & keywords/ }));
    expect(ask).toHaveBeenLastCalledWith("Which trends, topics and keywords are worth testing for me right now?");
  });

  it("keeps the fourth row out of production when no approved source is connected", () => {
    const overview = buildCreatorGrowthOverview({ sample: false, generatedAt: "2026-12-20T09:10:00.000Z", level: "L1", categories: [], accounts: [], reviews: [] });
    render(<GrowthCoachCard overview={overview} onAsk={vi.fn()}/>);
    expect(overview.signals).toEqual({ state: "unavailable" });
    expect(screen.queryByRole("button", { name: /趨勢與關鍵字/ })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});
describe("GrowthCoachStateCard", () => {
  it("announces loading without showing actions or fabricated sample data", () => {
    render(<GrowthCoachStateCard state="loading"/>);
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("正在整理你最新的表現與回饋");
    expect(within(region).queryByRole("button")).toBeNull();
    expect(region).not.toHaveTextContent("示例資料");
  });

  it("explains unavailability, keeps retry explicit and disables it while retrying", () => {
    state.lang = "zh";
    const retry = vi.fn();
    const view = render(<GrowthCoachStateCard state="unavailable" onRetry={retry}/>);
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(region).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("alert")).toHaveTextContent("其他工作室功能仍可正常使用");
    fireEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
    view.rerender(<GrowthCoachStateCard state="unavailable" onRetry={retry} retrying/>);
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "重試中…" })).toBeDisabled();
    state.lang = "en";
    view.rerender(<GrowthCoachStateCard state="unavailable" onRetry={retry}/>);
    expect(screen.getByRole("region", { name: "Your growth snapshot" })).toHaveTextContent("Other Studio tools still work");
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});