import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { StudioShell } from "./StudioShell";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => <a href={to} className={className}>{children}</a>,
}));
vi.mock("./StudioJourney", () => ({ StudioJourney: () => null }));

it("groups the sidebar into five labelled areas and keeps every destination", () => {
  render(<StudioShell><p>page</p></StudioShell>);
  const nav = screen.getByRole("navigation", { name: "主要導覽" });
  const groups = within(nav).getAllByRole("group");
  expect(groups.map(group => group.getAttribute("aria-label"))).toEqual(["創作", "任務", "獎賞", "學習與動態", "帳戶"]);
  expect(within(nav).getAllByRole("link")).toHaveLength(14);
  expect(within(groups[1]).getByRole("link", { name: "我的任務" })).toHaveAttribute("href", "/creator/my-work");
});
