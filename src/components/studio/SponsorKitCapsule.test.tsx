import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { SponsorKitCapsule } from "./SponsorKitCapsule";

const state = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: state.lang }) }));
beforeEach(() => { cleanup(); state.lang = "zh"; });

function readyOverview() {
  const sample = createSampleGrowthOverview();
  return {
    ...sample,
    performance: { ...sample.performance, featured: sample.performance.featured ? { ...sample.performance.featured, ownerVerified: true } : null },
    sponsor: { ...sample.sponsor, checks: sample.sponsor.checks.map(check => check.id === "social" ? { ...check, done: true } : check), completed: 4, focus: null },
  };
}

describe("SponsorKitCapsule", () => {
  it("starts as a compact evidence summary and opens an editable, boundary-aware draft", async () => {
    render(<SponsorKitCapsule overview={createSampleGrowthOverview()} onAsk={vi.fn()}/>);
    const toggle = screen.getByRole("button", { name: /品牌合作簡介.*草稿 · 已齊備 3\/4 項證明/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("textbox", { name: "品牌合作簡介文字" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const editor = screen.getByRole("textbox", { name: "品牌合作簡介文字" });
    expect((editor as HTMLTextAreaElement).value).toContain("我主要創作咖啡、生活內容。");
    expect((editor as HTMLTextAreaElement).value).toContain("中位數係 83 次");
    expect((editor as HTMLTextAreaElement).value).not.toContain("islandcoffee.hk");
    expect((editor as HTMLTextAreaElement).value).not.toContain("已經驗證");
    expect(screen.getByRole("note")).toHaveTextContent("只係草稿");
    const evidence = screen.getByRole("list", { name: "證明清單" });
    expect(within(evidence).getAllByRole("listitem")).toHaveLength(4);
    expect(within(evidence).getAllByText("已齊備")).toHaveLength(3);
    expect(within(evidence).getByText("待補")).toBeVisible();
    expect(screen.getByText(/品牌仍然自行決定邀請或者贊助/)).toBeVisible();
  });

  it("keeps an edited draft, copies only the creator text, builds a text download and can reset", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SponsorKitCapsule overview={createSampleGrowthOverview()} onAsk={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button", { name: /品牌合作簡介/ }));
    const editor = screen.getByRole("textbox", { name: "品牌合作簡介文字" });
    const suggested = (editor as HTMLTextAreaElement).value;
    fireEvent.change(editor, { target: { value: "  我係香港咖啡創作者，只會引用已核實資料。  " } });
    expect(screen.getByText("已修改")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "複製簡介" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("我係香港咖啡創作者，只會引用已核實資料。"));
    expect(await screen.findByRole("status")).toHaveTextContent("已複製簡介");
    const download = screen.getByRole("link", { name: "下載文字" });
    expect(download).toHaveAttribute("download", "creator-sponsor-introduction.txt");
    expect(decodeURIComponent(download.getAttribute("href") ?? "")).toContain("我係香港咖啡創作者，只會引用已核實資料。");
    fireEvent.click(screen.getByRole("button", { name: "還原建議" }));
    expect(editor).toHaveValue(suggested);
    expect(screen.queryByText("已修改")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("marks stale performance as needing an update and keeps its numbers out of the draft", () => {
    const sample = createSampleGrowthOverview();
    const stale = { ...sample, performance: { ...sample.performance, featured: sample.performance.featured ? { ...sample.performance.featured, syncStatus: "failed" as const } : null } };
    render(<SponsorKitCapsule overview={stale} onAsk={vi.fn()}/>);
    const toggle = screen.getByRole("button", { name: /草稿 · 已齊備 2\/4 項證明/ });
    fireEvent.click(toggle);
    expect((screen.getByRole("textbox", { name: "品牌合作簡介文字" }) as HTMLTextAreaElement).value).not.toContain("中位數");
    expect(screen.getAllByText("需更新")).toHaveLength(1);
    expect(screen.getByText(/再同步一次/)).toBeVisible();
  });

  it("shows an all-ready English kit without a draft warning and reports clipboard failure without losing the edit", async () => {
    state.lang = "en";
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    render(<SponsorKitCapsule overview={readyOverview()} onAsk={vi.fn()}/>);
    const toggle = screen.getByRole("button", { name: /Sponsor kit.*4 evidence items ready/ });
    fireEvent.click(toggle);
    expect(screen.queryByRole("note")).toBeNull();
    const editor = screen.getByRole("textbox", { name: "Sponsor introduction" });
    expect((editor as HTMLTextAreaElement).value).toContain("My verified Instagram account is @islandcoffee.hk.");
    fireEvent.change(editor, { target: { value: "Keep this edited introduction." } });
    fireEvent.click(screen.getByRole("button", { name: "Copy introduction" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy");
    expect(editor).toHaveValue("Keep this edited introduction.");
  });

  it("hands the edited introduction and unresolved evidence to Studio as an editable prompt", () => {
    const ask = vi.fn<(prompt: string) => boolean>(() => false);
    render(<SponsorKitCapsule overview={createSampleGrowthOverview()} onAsk={ask}/>);
    const toggle = screen.getByRole("button", { name: /品牌合作簡介/ });
    fireEvent.click(toggle);
    const editor = screen.getByRole("textbox", { name: "品牌合作簡介文字" });
    fireEvent.change(editor, { target: { value: "  我係香港咖啡創作者，只引用已核實資料。  " } });
    fireEvent.click(screen.getByRole("button", { name: "請 Studio 幫我寫合作邀請" }));
    expect(ask).toHaveBeenCalledTimes(1);
    const prompt = String(ask.mock.calls[0][0]);
    expect(prompt).toContain("先問我目標品牌同合作目的");
    expect(prompt).toContain("品牌合作簡介：\n我係香港咖啡創作者，只引用已核實資料。");
    expect(prompt).toContain("尚未齊備嘅證明：已驗證社群帳號。");
    expect(prompt).toContain("唔好自行加入收費、預算、受眾規模、成效或保證");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(editor).toHaveValue("  我係香港咖啡創作者，只引用已核實資料。  ");
  });

  it("asks Studio in English without a gap section when all evidence is ready and collapses after insertion", () => {
    state.lang = "en";
    const ask = vi.fn();
    render(<SponsorKitCapsule overview={readyOverview()} onAsk={ask}/>);
    const toggle = screen.getByRole("button", { name: /Sponsor kit.*4 evidence items ready/ });
    fireEvent.click(toggle);
    const editor = screen.getByRole("textbox", { name: "Sponsor introduction" });
    fireEvent.change(editor, { target: { value: "My edited introduction." } });
    fireEvent.click(screen.getByRole("button", { name: "Draft outreach in Studio" }));
    expect(ask).toHaveBeenCalledTimes(1);
    const prompt = String(ask.mock.calls[0][0]);
    expect(prompt).toContain("Ask me for the target brand and collaboration goal before adding details.");
    expect(prompt).toContain("Sponsor introduction:\nMy edited introduction.");
    expect(prompt).not.toContain("Unresolved evidence gaps");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });});