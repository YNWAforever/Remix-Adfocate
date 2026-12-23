import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  fetchBrandMe: vi.fn(),
  fetchBrandMissions: vi.fn(),
  reportAuthError: vi.fn(),
  brandRole: "owner" as "owner" | "member",
  signOut: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("@/lib/brand", () => ({
  fetchBrandMe: h.fetchBrandMe,
  fetchBrandMissions: h.fetchBrandMissions,
  publishBrandMission: vi.fn(),
  closeBrandMission: vi.fn(),
  deleteBrandMission: vi.fn(),
  brandKeys: {
    me: () => ["brand-me"],
    missions: (s: string) => ["brand-missions", s],
    mission: (id: string) => ["brand-mission", id],
  },
  BrandAuthError: class extends Error {
    readonly status: number;
    constructor(message: string) {
      super(message);
      this.status = message === "401" ? 401 : 403;
    }
  },
}));
vi.mock("@/lib/admin", () => ({ AdminRequestError: class extends Error {} }));
vi.mock("@/components/brand/BrandAuthContext", () => ({
  useBrandAuth: () => ({
    brand: { email: "b@x", workspaceId: "w1", workspaceName: "Acme", role: h.brandRole },
    reportAuthError: h.reportAuthError,
  }),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: h.signOut,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));
vi.mock("@tanstack/react-router", async (orig) => {
  const actual = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Link: ({ to, children, ...p }: any) => <a href={to} {...p}>{children}</a>,
    useNavigate: () => h.navigate,
  };
});

import { BrandAuthGate } from "@/components/brand/BrandAuthGate";
import { Route as MissionsRoute } from "./brand.missions.index";
import { BrandAuthError } from "@/lib/brand";

function withClient(node: React.ReactNode, client = new QueryClient()) {
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("BrandAuthGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.signOut.mockResolvedValue(undefined);
    localStorage.setItem("lang", "zh");
  });

  it("shows loading then renders children when fetchBrandMe resolves", async () => {
    let resolve!: (v: unknown) => void;
    h.fetchBrandMe.mockReturnValue(new Promise((r) => { resolve = r; }));
    withClient(<BrandAuthGate>{(brand) => <div>OK {brand.workspaceName}</div>}</BrandAuthGate>);
    expect(screen.getByText("載入中…")).toBeInTheDocument();
    resolve({ brand: { email: "b@x", workspaceId: "w1", workspaceName: "Acme", role: "owner" } });
    await waitFor(() => expect(screen.getByText("OK Acme")).toBeInTheDocument());
  });

  it("shows the no-access card + sign-in link on a BrandAuthError", async () => {
    h.fetchBrandMe.mockRejectedValue(new BrandAuthError("403"));
    withClient(<BrandAuthGate>{() => <div>SHOULD NOT RENDER</div>}</BrandAuthGate>);
    await waitFor(() =>
      expect(screen.getByText("沒有品牌存取權 — 請聯絡你的 Fimmick 對接人。")).toBeInTheDocument(),
    );
    const link = screen.getByText("前往登入");
    expect(link.getAttribute("href")).toBe("/brand/login");
  });

  it("shows sign-in recovery for an expired brand session", async () => {
    h.fetchBrandMe.mockRejectedValue(new BrandAuthError("401"));
    withClient(<BrandAuthGate>{() => <div>SHOULD NOT RENDER</div>}</BrandAuthGate>);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("請重新登入以繼續使用品牌平台。"),
    );
    expect(screen.queryByText("SHOULD NOT RENDER")).not.toBeInTheDocument();
    expect(screen.getByText("前往登入")).toHaveAttribute("href", "/brand/login");
  });

  it("clears brand-scoped cache and signs out locally when a child reports 401", async () => {
    const client = new QueryClient();
    client.setQueryData(["brand-missions", ""], { missions: [{ id: "private" }] });
    h.fetchBrandMe.mockResolvedValue({
      brand: { email: "b@x", workspaceId: "w1", workspaceName: "Acme", role: "owner" },
    });
    withClient(
      <BrandAuthGate>
        {(_, reportAuthError) => (
          <button type="button" onClick={() => reportAuthError(new BrandAuthError("401"))}>expire</button>
        )}
      </BrandAuthGate>,
      client,
    );
    fireEvent.click(await screen.findByRole("button", { name: "expire" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("請重新登入以繼續使用品牌平台。"));
    expect(client.getQueryData(["brand-missions", ""])).toBeUndefined();
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("signs out locally, clears cached brand data, and returns to login", async () => {
    const client = new QueryClient();
    client.setQueryData(["brand-me"], { brand: { workspaceName: "Private" } });
    h.fetchBrandMe.mockResolvedValue({
      brand: { email: "b@x", workspaceId: "w1", workspaceName: "Acme", role: "owner" },
    });
    withClient(
      <BrandAuthGate>
        {(_, __, signOut) => <button type="button" onClick={() => void signOut()}>leave</button>}
      </BrandAuthGate>,
      client,
    );
    fireEvent.click(await screen.findByRole("button", { name: "leave" }));
    await waitFor(() => expect(h.signOut).toHaveBeenCalledWith({ scope: "local" }));
    expect(client.getQueryData(["brand-me"])).toBeUndefined();
    expect(h.navigate).toHaveBeenCalledWith({ to: "/brand/login" });
  });
});

describe("brand missions list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.brandRole = "owner";
    localStorage.setItem("lang", "zh");
  });

  async function showMission(role: "owner" | "member", status: "draft" | "active") {
    h.brandRole = role;
    h.fetchBrandMissions.mockResolvedValue({
      missions: [
        { id: "m1", slug: "test-x", title: "夏日企劃", status, mission_type: "ugc", points_reward: 100, cash_reward: null, filled: 0, quota: 10, deadline: null },
      ],
    });
    const C = MissionsRoute.options.component as React.ComponentType;
    withClient(<C />);
    await screen.findByText("夏日企劃");
  }

  it("hides draft Delete from a brand member", async () => {
    await showMission("member", "draft");
    expect(screen.queryByRole("button", { name: "刪除" })).not.toBeInTheDocument();
  });

  it("shows draft Delete to a brand owner", async () => {
    await showMission("owner", "draft");
    expect(screen.getByRole("button", { name: "刪除" })).toBeInTheDocument();
  });

  it.each(["owner", "member"] as const)("hides active Delete from a brand %s", async (role) => {
    await showMission(role, "active");
    expect(screen.queryByRole("button", { name: "刪除" })).not.toBeInTheDocument();
  });

  it("renders a mission title and its status chip", async () => {
    h.fetchBrandMissions.mockResolvedValue({
      missions: [
        { id: "m1", slug: "test-x", title: "夏日企劃", status: "draft", mission_type: "ugc", points_reward: 100, cash_reward: null, filled: 0, quota: 10, deadline: null },
      ],
    });
    const C = MissionsRoute.options.component as React.ComponentType;
    withClient(<C />);
    await waitFor(() => expect(screen.getByText("夏日企劃")).toBeInTheDocument());
    expect(screen.getByText("草稿")).toBeInTheDocument();
  });
});
