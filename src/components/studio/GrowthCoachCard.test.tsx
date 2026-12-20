import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { growthCoachCopy } from "@/lib/studio/growthCoach";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
import { GrowthCoachCard } from "./GrowthCoachCard";

beforeEach(() => { cleanup(); state.lang = "zh"; });

describe("GrowthCoachCard", () => {
  it("shows the three evidence-backed results and asks the matching editable question", () => {
    const overview = createSampleGrowthOverview();
    const ask = vi.fn();
    render(<GrowthCoachCard overview={overview} onAsk={ask}/>);
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(region).toHaveTextContent("示例資料");
    expect(region).toHaveTextContent("最近內容表現");
    expect(region).toHaveTextContent("186 次讚好及留言");
    expect(region).toHaveTextContent("品牌任務評語");
    expect(region).toHaveTextContent("品牌最新評語：節奏自然。請加上字幕");
    expect(region).toHaveTextContent("品牌合作準備");
    expect(region).toHaveTextContent("已完成 3/4 項品牌合作準備");
    const copy = growthCoachCopy(overview, "zh-HK");
    fireEvent.click(screen.getByRole("button", { name: /最近內容表現/ }));
    fireEvent.click(screen.getByRole("button", { name: /品牌任務評語/ }));
    fireEvent.click(screen.getByRole("button", { name: /品牌合作準備/ }));
    expect(ask.mock.calls.map(call => call[0])).toEqual([copy.performance.prompt, copy.feedback.prompt, copy.sponsor.prompt]);
  });

  it("uses English labels and actions when the interface is English", () => {
    state.lang = "en";
    const overview = createSampleGrowthOverview();
    const ask = vi.fn();
    render(<GrowthCoachCard overview={overview} onAsk={ask}/>);
    expect(screen.getByRole("region", { name: "Your growth snapshot" })).toHaveTextContent("Sample data");
    fireEvent.click(screen.getByRole("button", { name: /Recent performance/ }));
    expect(ask).toHaveBeenCalledWith("What's working in my recent content?");
  });
});
