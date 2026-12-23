import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";

const h = vi.hoisted(() => ({ fetchBrandMission: vi.fn() }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ missionId: "m1" }) }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/brand/BrandAuthContext", () => ({
  useBrandAuth: () => ({ brand: { workspaceName: "Demo" }, reportAuthError: vi.fn() }),
}));
vi.mock("@/lib/brand", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchBrandMission: h.fetchBrandMission,
}));

import { Route } from "./brand.missions.$missionId";

async function open(status: string, mission_type: string) {
  h.fetchBrandMission.mockResolvedValue({
    mission: { id: "m1", workspace_id: "w1", slug: "launch", title: "Launch", mission_type, status, filled: 0, quota: 10, points_reward: 100, cash_reward: 25 },
  });
  const Page = (Route as unknown as { component: React.ComponentType }).component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider><QueryClientProvider client={client}><Page /></QueryClientProvider></I18nProvider>);
  await screen.findByLabelText("標題");
}

describe("brand mission editor rewards", () => {
  it.each([["ugc", ["積分獎勵", "現金獎勵"]], ["performance_cpm", ["CPM 單價", "預算池"]]])(
    "locks only the rewards of a published %s mission nobody has joined", async (type, labels) => {
      await open("active", type);
      for (const label of labels) expect(screen.getByLabelText(label)).toBeDisabled();
      for (const label of ["標題", "參與方式", "等級要求", "名額", "截止日期"]) expect(screen.getByLabelText(label)).toBeEnabled();
      expect(screen.queryByText(/只可延後|不可低於已參與人數/)).toBeNull();
    });
  it("keeps draft rewards editable", async () => {
    await open("draft", "ugc");
    for (const label of ["積分獎勵", "現金獎勵"]) expect(screen.getByLabelText(label)).toBeEnabled();
  });
});
