// src/routes/-admin.rewards.test.tsx
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  fetchGifts: vi.fn(), createGift: vi.fn(), updateGift: vi.fn(), addGiftCodes: vi.fn(),
  can: vi.fn(() => true),
  workspace: "ws1",
}));
vi.mock("@tanstack/react-router", async (i) => ({ ...(await i<object>()), createFileRoute: () => (o: unknown) => o }));
vi.mock("@/components/admin/AdminAuthContext", () => ({ useAdminAuth: () => ({ authed: true, staff: { userId: "u1", email: "a@x" }, reportAuthError: vi.fn() }) }));
vi.mock("@/components/admin/AdminWorkspaceContext", () => ({ useAdminWorkspace: () => ({ workspace: h.workspace, setWorkspace: vi.fn() }) }));
vi.mock("@/components/admin/StaffAccessContext", () => ({ useStaffAccess: () => ({ can: h.can }) }));
vi.mock("@/lib/admin", () => {
  class AdminRequestError extends Error {
    constructor(message: string, public code?: string, public fields?: Record<string, string>) { super(message); }
  }
  return {
    fetchGifts: h.fetchGifts, createGift: h.createGift, updateGift: h.updateGift, addGiftCodes: h.addGiftCodes,
    adminKeys: { gifts: (w: string) => ["admin-gifts", w] },
    AdminAuthError: class extends Error {}, AdminRequestError,
  };
});

import { Route } from "./admin.rewards";
import { AdminRequestError } from "@/lib/admin";

const gift = {
  id: "g1", workspace_id: "ws1", name: "HK$50 現金券", description: null, category: null, points_cost: 500,
  stock_remaining: 3, gift_type: "voucher", image_url: null, status: "available", valid_from: null, valid_to: null,
  created_at: "2026-12-01T00:00:00Z", codes_available: 3,
};

const C = (Route as unknown as { component: React.ComponentType }).component;
function r() {
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><C /></QueryClientProvider>);
  return { ...view, rerender: () => view.rerender(<QueryClientProvider client={client}><C /></QueryClientProvider>) };
}

describe("admin rewards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.can.mockReturnValue(true);
    h.workspace = "ws1";
    h.fetchGifts.mockResolvedValue({ gifts: [gift] });
  });

  it("lists the workspace's rewards with cost, type and codes left", async () => {
    r();
    await screen.findByText("HK$50 現金券");
    expect(h.fetchGifts).toHaveBeenCalledWith("ws1");
    expect(screen.getByText("上架中")).toBeInTheDocument();
    expect(screen.getByText(/500 積分 · 現金券 · 剩餘 3 個兌換碼/)).toBeInTheDocument();
  });

  it("is read-only without reward settings", async () => {
    h.can.mockReturnValue(false);
    r();
    await screen.findByText("HK$50 現金券");
    expect(screen.queryByRole("button", { name: /新獎賞|編輯|下架|加入兌換碼/ })).not.toBeInTheDocument();
  });

  it("switches a reward off", async () => {
    h.updateGift.mockResolvedValue({ gift: { ...gift, status: "closed" } });
    r();
    fireEvent.click(await screen.findByRole("button", { name: "下架" }));
    await waitFor(() => expect(h.updateGift).toHaveBeenCalledWith("ws1", "g1", { status: "closed" }));
  });

  it("creates a reward from the form and shows the server's field errors", async () => {
    h.createGift.mockRejectedValueOnce(new AdminRequestError("請修正欄位後再儲存", "validation", { points_cost: "所需積分須為整數" }));
    h.createGift.mockResolvedValueOnce({ gift });
    r();
    fireEvent.click(await screen.findByRole("button", { name: "+ 新獎賞" }));
    const form = screen.getByRole("form", { name: "新獎賞" });
    fireEvent.change(within(form).getByLabelText("名稱"), { target: { value: "電子書" } });
    fireEvent.change(within(form).getByLabelText("所需積分"), { target: { value: "300" } });
    fireEvent.change(within(form).getByLabelText("類型"), { target: { value: "digital" } });
    fireEvent.click(within(form).getByRole("button", { name: "儲存" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("所需積分須為整數");
    expect(h.createGift).toHaveBeenCalledWith("ws1", expect.objectContaining({ name: "電子書", points_cost: 300, gift_type: "digital", valid_from: null }));
    fireEvent.click(within(form).getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "新獎賞" })).not.toBeInTheDocument());
  });

  it("adds pasted codes once each", async () => {
    h.addGiftCodes.mockResolvedValue({ added: 2 });
    r();
    fireEvent.click(await screen.findByRole("button", { name: "加入兌換碼" }));
    const form = screen.getByRole("form", { name: "加入兌換碼" });
    fireEvent.change(within(form).getByLabelText("兌換碼"), { target: { value: "AAA-1\nBBB-2, AAA-1\n" } });
    fireEvent.click(within(form).getByRole("button", { name: "加入 2 個" }));
    await waitFor(() => expect(h.addGiftCodes).toHaveBeenCalledWith("ws1", "g1", ["AAA-1", "BBB-2"]));
  });

  it("drops an open draft when staff switch to another brand", async () => {
    const view = r();
    fireEvent.click(await screen.findByRole("button", { name: "+ 新獎賞" }));
    fireEvent.change(within(screen.getByRole("form", { name: "新獎賞" })).getByLabelText("名稱"), { target: { value: "A 的草稿" } });
    h.workspace = "ws2";
    view.rerender();
    await waitFor(() => expect(h.fetchGifts).toHaveBeenCalledWith("ws2"));
    expect(screen.queryByRole("form", { name: "新獎賞" })).not.toBeInTheDocument();
    expect(h.createGift).not.toHaveBeenCalled();
  });
});
