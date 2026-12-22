import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ fetchApplications: vi.fn(), acceptApplication: vi.fn(), declineApplication: vi.fn(), reportAuthError: vi.fn() }));
vi.mock("@/components/admin/AdminAuthContext", () => ({ useAdminAuth: () => ({ authed: true, staff: { userId: "u1", email: "a@x" }, reportAuthError: h.reportAuthError }) }));
vi.mock("@/components/admin/AdminWorkspaceContext", () => ({ useAdminWorkspace: () => ({ workspace: "", setWorkspace: vi.fn() }) }));
vi.mock("@/lib/admin", () => ({
  fetchApplications: h.fetchApplications,
  acceptApplication: h.acceptApplication,
  declineApplication: h.declineApplication,
  adminKeys: { applications: (ws: string) => ["admin-applications", ws] },
  AdminAuthError: class extends Error {},
}));
vi.mock("@/components/operator/OperatorBadges", () => ({
  ReviewBadge: ({ status }: { status: string }) => <span>{status}</span>,
  ShortlistBadge: ({ status }: { status: string }) => <span>{status}</span>,
}));

import { Route } from "./admin.applications";
import { AdminAuthError } from "@/lib/admin";

function r() {
  const C = Route.options.component as React.ComponentType;
  return render(<QueryClientProvider client={new QueryClient()}><C /></QueryClientProvider>);
}

describe("admin applications tab", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists applications and accepts one", async () => {
    h.fetchApplications.mockResolvedValue({
      applications: [{
        id: "a1", mission_id: "m1", creator_id: "c1",
        creator_review: { status: "needs_review", risk_level: "unknown" },
        mission_shortlist: null,
        creators: { display_name: "Amy" },
        missions: { slug: "m1", title: "夏日面膜", points_reward: 100 },
      }],
    });
    h.acceptApplication.mockResolvedValue({});
    r();
    await screen.findByText("Amy");
    expect(screen.getByText("needs_review")).toBeInTheDocument();
    expect(screen.getByText("not shortlisted")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("接受"));
    await waitFor(() => expect(h.acceptApplication).toHaveBeenCalledWith("a1", expect.any(String)));
  });

  it("UC-C25 retains the decline reason and row after a failure and retries explicitly", async () => {
    h.fetchApplications.mockResolvedValue({ applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }] });
    h.declineApplication.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue({});
    r(); await screen.findByText("Amy");
    const reason = screen.getByLabelText(/拒絕原因/);
    expect(screen.getByLabelText("拒絕")).toBeDisabled();
    fireEvent.change(reason, { target: { value: "Please improve the portfolio" } });
    fireEvent.click(screen.getByLabelText("拒絕")); await screen.findByRole("alert");
    expect(reason).toHaveValue("Please improve the portfolio"); expect(screen.getByText("Amy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^(重試|Retry)$/ }));
    await waitFor(() => expect(h.declineApplication).toHaveBeenCalledTimes(2));
    expect(h.declineApplication.mock.calls[0]).toEqual(["a1", "Please improve the portfolio", expect.any(String)]);
    expect(h.declineApplication.mock.calls[1]).toEqual(h.declineApplication.mock.calls[0]);
  });

  it("UC-A10 shows who already processed the application and keeps local input on409", async () => {
    h.fetchApplications.mockResolvedValue({ applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }] });
    h.declineApplication.mockRejectedValue(Object.assign(new Error("Already processed by Test operator at 2026-10-25 18:00 HKT"), { status: 409, code: "APPLICATION_DECIDED" }));
    r(); await screen.findByText("Amy"); const reason = screen.getByLabelText(/拒絕原因/);
    fireEvent.change(reason, { target: { value: "My retained reason" } }); fireEvent.click(screen.getByLabelText("拒絕"));
    await screen.findByText(/Already processed by Test operator/); expect(reason).toHaveValue("My retained reason");
    expect(screen.getByText("Amy")).toBeInTheDocument(); expect(h.declineApplication).toHaveBeenCalledTimes(1);
  });

  it("UC-A06 uses the edited reason for a new command after a definitive validation rejection", async () => {
    h.fetchApplications.mockResolvedValue({ applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }] });
    h.declineApplication.mockRejectedValueOnce(Object.assign(new Error("Invalid reason"), { status: 400 })).mockResolvedValue({});
    r(); await screen.findByText("Amy"); const reason = screen.getByLabelText(/拒絕原因/);
    fireEvent.change(reason, { target: { value: "First reason" } }); fireEvent.click(screen.getByLabelText("拒絕")); await screen.findByRole("alert");
    fireEvent.change(reason, { target: { value: "Updated reason" } }); fireEvent.click(screen.getByRole("button", { name: /^(重試|Retry)$/ }));
    await waitFor(() => expect(h.declineApplication).toHaveBeenCalledTimes(2));
    expect(h.declineApplication.mock.calls[0]).toEqual(["a1", "First reason", expect.any(String)]);
    expect(h.declineApplication.mock.calls[1]).toEqual(["a1", "Updated reason", expect.any(String)]);
    expect(h.declineApplication.mock.calls[1][2]).not.toBe(h.declineApplication.mock.calls[0][2]);
    expect(reason).toHaveValue("Updated reason");
  });

  it("replays the original decline command after a lost response while retaining newer local input", async () => {
    h.fetchApplications.mockResolvedValue({ applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }] });
    h.declineApplication.mockRejectedValueOnce(new TypeError("Response lost after commit")).mockResolvedValue({});
    r(); await screen.findByText("Amy"); const reason = screen.getByLabelText(/拒絕原因/);
    fireEvent.change(reason, { target: { value: "First reason" } });
    fireEvent.click(screen.getByLabelText("拒絕")); await screen.findByRole("alert");
    fireEvent.change(reason, { target: { value: "Updated reason" } });
    fireEvent.click(screen.getByRole("button", { name: /^(重試|Retry)$/ }));
    await waitFor(() => expect(h.declineApplication).toHaveBeenCalledTimes(2));
    expect(h.declineApplication.mock.calls[1]).toEqual(h.declineApplication.mock.calls[0]);
    expect(reason).toHaveValue("Updated reason");
  });

  it("gives a deliberately changed decline command a new identity after a lost response", async () => {
    h.fetchApplications.mockResolvedValue({ applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }] });
    h.declineApplication.mockRejectedValueOnce(new TypeError("Response lost after commit")).mockResolvedValue({});
    r(); await screen.findByText("Amy"); const reason = screen.getByLabelText(/拒絕原因/);
    fireEvent.change(reason, { target: { value: "First reason" } });
    fireEvent.click(screen.getByLabelText("拒絕")); await screen.findByRole("alert");
    fireEvent.change(reason, { target: { value: "Updated reason" } });
    fireEvent.click(screen.getByLabelText("拒絕"));
    await waitFor(() => expect(h.declineApplication).toHaveBeenCalledTimes(2));
    expect(h.declineApplication.mock.calls[1]).toEqual(["a1", "Updated reason", expect.any(String)]);
    expect(h.declineApplication.mock.calls[1][2]).not.toBe(h.declineApplication.mock.calls[0][2]);
  });

  it("routes a 401 decision failure back to staff authentication", async () => {
    h.fetchApplications.mockResolvedValue({
      applications: [{ id: "a1", creators: { display_name: "Amy" }, missions: { title: "Test mission" } }],
    });
    h.acceptApplication.mockRejectedValueOnce(new AdminAuthError("unauthorized"));
    r();
    await screen.findByText("Amy");
    fireEvent.click(screen.getByLabelText("接受"));
    await waitFor(() => expect(h.reportAuthError).toHaveBeenCalledWith(expect.any(AdminAuthError)));
  });
});
