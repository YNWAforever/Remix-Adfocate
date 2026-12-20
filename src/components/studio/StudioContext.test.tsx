import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { defaultBrand, type BrandProfile, type StudioBrand } from "@/lib/studio/brand";
import type { StudioThread } from "@/lib/studio/types";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh" }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, ...props }: { children: ReactNode; to: string; search?: { c?: string; resume?: string } }) => {
    const href = to + (search?.c ? "?c=" + search.c + (search.resume ? "&resume=" + search.resume : "") : "");
    return <a href={href} {...props}>{children}</a>;
  },
}));
import { StudioContextStrip, StudioContinueRecent } from "./StudioContext";

const profile = (overrides: Partial<BrandProfile> = {}): BrandProfile => ({ ...defaultBrand.profile, ...overrides });
const named = (name: string, memories: string[] = [], enabled = true): StudioBrand => ({
  id: "brand-1", revision: 1,
  profile: profile({ name, memories, memoryEnabled: enabled }),
});
const thread = (title: string, id = "thread-1"): StudioThread => ({
  id, title, topic: "creation", mission_id: null, conversation_id: "c-" + id, revision: 0, created_at: "2026-12-14",
});

describe("StudioContextStrip", () => {
  it("asks a new creator to set up their brand", () => {
    const onSetup = vi.fn();
    render(<StudioContextStrip brand={{ ...defaultBrand, revision: 0 }} onManage={vi.fn()} onSetup={onSetup}/>);
    fireEvent.click(screen.getByRole("button", { name: /設定你的品牌/ }));
    expect(onSetup).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/記憶/)).not.toBeInTheDocument();
  });

  it("shows the brand name and memory count and opens settings when tapped", () => {
    const onManage = vi.fn();
    const brand = named("Island Coffee", ["Short lines", "Warm tone"]);
    render(<StudioContextStrip brand={brand} onManage={onManage} onSetup={vi.fn()}/>);
    expect(screen.getByText("Island Coffee")).toBeInTheDocument();
    expect(screen.getByText("2 個記憶")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Island Coffee/ }));
    expect(onManage).toHaveBeenCalledTimes(1);
  });

  it("shows a paused memory state when the creator disabled memory", () => {
    const brand = named("Island Coffee", ["Short lines"], false);
    render(<StudioContextStrip brand={brand} onManage={vi.fn()} onSetup={vi.fn()}/>);
    expect(screen.getByText("記憶已暫停")).toBeInTheDocument();
    expect(screen.queryByText(/個記憶/)).not.toBeInTheDocument();
  });
});

describe("StudioContinueRecent", () => {
  it("links to the most recent thread", () => {
    render(<StudioContinueRecent threads={[thread("Weekend café"), thread("Older", "thread-2")]}/>);
    expect(screen.getByText("Weekend café")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "繼續" })).toHaveAttribute("href", "/creator?c=thread-1");
  });

  it("renders nothing when there is no recent thread", () => {
    const { container } = render(<StudioContinueRecent/>);
    expect(container).toBeEmptyDOMElement();
  });
});
