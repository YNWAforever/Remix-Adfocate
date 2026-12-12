import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ fetchSubmissions: vi.fn(), approveSubmission: vi.fn(), rejectSubmission: vi.fn() }));
vi.mock("@/components/admin/AdminAuthContext", () => ({ useAdminAuth: () => ({ authed: true, staff: { userId: "u1", email: "a@x" }, reportAuthError: vi.fn() }) }));
vi.mock("@/components/admin/AdminWorkspaceContext", () => ({ useAdminWorkspace: () => ({ workspace: "", setWorkspace: vi.fn() }) }));
vi.mock("@/lib/admin", () => ({
  fetchSubmissions: h.fetchSubmissions,
  approveSubmission: h.approveSubmission,
  rejectSubmission: h.rejectSubmission,
  adminKeys: { submissions: (status: string, ws: string, overdue = false) => ["admin-submissions", status, ws, overdue] },
  AdminAuthError: class extends Error {},
}));

import { Route } from "./admin.submissions";

function r() {
  const C = Route.options.component as React.ComponentType;
  return render(<QueryClientProvider client={new QueryClient()}><C /></QueryClientProvider>);
}

describe("admin submissions tab", () => {
  beforeEach(() => vi.clearAllMocks());

  it("approves a submission with a quality rating", async () => {
    h.fetchSubmissions.mockResolvedValue({
      submissions: [{
        id: "s1", creator_id: "c1", status: "submitted", content_urls: ["https://ig.com/p/x"], submitted_at: null,
        creators: { display_name: "Amy" }, missions: { slug: "m1", title: "夏日面膜", points_reward: 100 },
      }],
    });
    h.approveSubmission.mockResolvedValue({});
    r();
    await screen.findByText("Amy");
    fireEvent.change(screen.getByLabelText("品質評分"), { target: { value: "5" } });
    fireEvent.click(screen.getByLabelText("批准"));
    await waitFor(() => expect(h.approveSubmission).toHaveBeenCalledWith("s1", { notes: undefined, rating: 5 }));
  });

  it("shows the overdue badge and filters the queue", async () => {
    h.fetchSubmissions.mockResolvedValue({
      submissions: [{
        id: "s1", creator_id: "c1", status: "submitted", content_urls: ["https://ig.com/p/x"], submitted_at: null,
        overdue: true, review_deadline: new Date(Date.now() - 3_600_000).toISOString(),
        creators: { display_name: "Amy" }, missions: { slug: "m1", title: "夏日面膜", points_reward: 100 },
      }],
      overdue_count: 1,
    });
    r();
    await screen.findByText("Amy");
    expect(screen.getByText("已逾期")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "只看逾期 · 1" }));
    await waitFor(() => expect(h.fetchSubmissions).toHaveBeenCalledWith("submitted", "", "", true));
  });

  it("shows no overdue badge on a submission still inside its review window", async () => {
    h.fetchSubmissions.mockResolvedValue({
      submissions: [{
        id: "s1", creator_id: "c1", status: "submitted", content_urls: ["https://ig.com/p/x"], submitted_at: new Date().toISOString(),
        overdue: false, review_deadline: new Date(Date.now() + 48 * 3_600_000).toISOString(),
        creators: { display_name: "Amy" }, missions: { slug: "m1", title: "夏日面膜", points_reward: 100 },
      }],
      overdue_count: 0,
    });
    r();
    await screen.findByText("Amy");
    expect(screen.queryByText("已逾期")).toBeNull();
    expect(screen.getByRole("button", { name: "只看逾期" })).toHaveAttribute("aria-pressed", "false");
  });

  it("requires a reason and a confirmation before declining", async () => {
    h.fetchSubmissions.mockResolvedValue({
      submissions: [{
        id: "s1", creator_id: "c1", status: "submitted", content_urls: ["https://ig.com/p/x"], submitted_at: null,
        creators: { display_name: "Amy" }, missions: { slug: "m1", title: "夏日面膜", points_reward: 100 },
      }],
    });
    h.rejectSubmission.mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm");
    r();
    await screen.findByText("Amy");
    expect(screen.getByLabelText("拒絕")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("審批備註"), { target: { value: "  畫面太暗  " } });
    confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByLabelText("拒絕"));
    expect(h.rejectSubmission).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    fireEvent.click(screen.getByLabelText("拒絕"));
    await waitFor(() => expect(h.rejectSubmission).toHaveBeenCalledWith("s1", "畫面太暗"));
    confirm.mockRestore();
  });
});
