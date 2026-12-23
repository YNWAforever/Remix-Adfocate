import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ useCampaign: vi.fn() }));
vi.mock("@tanstack/react-router", async original => ({
  ...await original<object>(),
  Link: ({ to, params, children }: { to: string; params?: Record<string, string>; children: React.ReactNode }) =>
    <a href={to.replace(/\$(\w+)/g, (_, key) => params?.[key] ?? key)}>{children}</a>,
}));
vi.mock("@/lib/queries/kocmax", () => ({ useCampaign: h.useCampaign, useCampaignLeaderboard: () => ({ data: [] }) }));
import { Route } from "./_app.creator.campaigns.$slug";

it("opens the campaign's active missions and shows rewards in the creator's language", () => {
  h.useCampaign.mockReturnValue({ isLoading: false, isError: false, data: {
    campaign: { title: "夏日挑戰", description: null, ends_at: "2099-01-01T00:00:00Z", goal_target: 3,
      completion_bonus_points: 100, completion_bonus_xp: 50, prize_tiers: [{ rank_from: 1, rank_to: 1, cash: 500, points: 80, xp: 40 }] },
    missions: [
      { mission_id: "m1", missions: { title: "咖啡店打卡", slug: "ugc-cafe", status: "active" } },
      { mission_id: "m2", missions: { title: "已完結任務", slug: "old", status: "closed" } },
    ],
    my_progress: { approved: 1, goal_reached: false, bonus_granted: false, prize_rank: null, rank: null },
  } });
  Route.useParams = (() => ({ slug: "summer" })) as never;
  const Page = Route.options.component as React.ComponentType;
  const { container } = render(<Page />);
  expect(screen.getByRole("link", { name: "咖啡店打卡" })).toHaveAttribute("href", "/creator/missions/ugc-cafe");
  expect(screen.queryByRole("link", { name: "已完結任務" })).toBeNull();
  expect(screen.getByText("已完結任務")).toBeInTheDocument();
  expect(container).toHaveTextContent("+100 積分 · +50 經驗值");
  expect(container).toHaveTextContent("HK$500 · 80 積分 · 40 經驗值");
  expect(container).not.toHaveTextContent(/pts|XP/);
});
