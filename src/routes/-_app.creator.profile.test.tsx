import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

const { mockNavigate } = vi.hoisted(() => ({ mockNavigate: vi.fn() }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode } & Record<string, unknown>) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

const hoisted = vi.hoisted(() => ({
  update: vi.fn(),
  pending: false,
  signOut: vi.fn(),
  me: {
    data: {
      id: "u1",
      display_name: "阿明",
      level: "L1",
      level_seen: "L1",
      xp: 600,
      categories: ["美容", "科技"],
      social_handles: [{ platform: "Instagram", handle: "@ming", followers: 500, verified: true }],
      onboarding_step: 5,
      onboarding_completed: true,
      referral_code: "ABCD1234",
    },
    isLoading: false,
    isError: false,
    error: null as Error | null,
  },
}));
vi.mock("@/lib/queries/kocmax", () => ({
  useMe: () => hoisted.me,
  useUpdateProfile: () => ({ mutateAsync: hoisted.update, isPending: hoisted.pending }),
  useSocialAccounts: () => ({ data: [], isLoading: false, isError: false }),
  useAddSocialAccount: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useScanSocialAccount: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useIssueVerification: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useConfirmVerification: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUseSocialAvatar: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProfileMedia: () => ({
    data: {
      avatarUrl: null,
      portfolioLinks: [],
      publicHighlights: [],
      published: { avatarUrl: null, highlights: [], publishedAt: null },
      completeness: { score: 0, items: [] },
    },
    isLoading: false,
    isError: false,
  }),
  useCreateAvatarUpload: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSelectUploadedAvatar: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreatePortfolioLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdatePortfolioLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePortfolioLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublishProfileMedia: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: hoisted.signOut } } }));

import { Route } from "./_app.creator.profile";

function renderProfile() {
  const C = Route.options.component as React.ComponentType;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <C />
    </QueryClientProvider>,
  );
}

describe("Profile page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.me.isError = false;
    hoisted.me.error = null;
    hoisted.pending = false;
    hoisted.update.mockResolvedValue({});
    hoisted.signOut.mockResolvedValue({ error: null });
  });

  it("renders name, level, categories and referral code", () => {
    renderProfile();
    expect(screen.getByText("阿明")).toBeInTheDocument();
    expect(screen.getByText("KOC 新手")).toBeInTheDocument();
    expect(screen.getByText(/看護照/).closest("a")).toHaveAttribute("href", "/creator/passport");
    expect(screen.getByText("美容")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "社交帳號" })).toBeInTheDocument();
    expect(screen.getByText("ABCD1234")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "創作者媒體" })).toBeInTheDocument();
  });
  it("keeps denied profile cache hidden through later outages until an authorized read succeeds", () => {
    const view = renderProfile();
    expect(screen.getByText("ABCD1234")).toBeInTheDocument();
    const C = Route.options.component as React.ComponentType;
    const client = new QueryClient();
    for (const error of [new ApiError(403, "forbidden", "Denied"), new ApiError(503, "unavailable", "Unavailable"), new TypeError("Network unavailable")]) {
      hoisted.me.isError = true; hoisted.me.error = error;
      view.rerender(<QueryClientProvider client={client}><C /></QueryClientProvider>);
      expect(screen.queryByText("ABCD1234")).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    }
    hoisted.me.isError = false; hoisted.me.error = null;
    view.rerender(<QueryClientProvider client={client}><C /></QueryClientProvider>);
    expect(screen.getByText("ABCD1234")).toBeInTheDocument();
  });
  it.each([401, 403, 404, 503])("handles cached private profile data after a %s response", status => {
    hoisted.me.isError = true;
    hoisted.me.error = new ApiError(status, "read_failed", "Read failed");
    renderProfile();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    if (status === 503) expect(screen.getByText("ABCD1234")).toBeInTheDocument();
    else expect(screen.queryByText("ABCD1234")).not.toBeInTheDocument();
  });

  it("reveals edit inputs when 編輯 is tapped", () => {
    renderProfile();
    fireEvent.click(screen.getByText("編輯"));
    expect(screen.getByLabelText("顯示名稱")).toBeInTheDocument();
    expect(screen.getByLabelText("Instagram 帳號")).toBeInTheDocument();
    expect(screen.getByLabelText("Threads 帳號")).toBeInTheDocument();
  });

  it("locks edited input while the profile write is pending", () => {
    hoisted.pending = true; renderProfile(); fireEvent.click(screen.getByText("編輯"));
    expect(screen.getByLabelText("顯示名稱")).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
  });

  it("saves edited values via useUpdateProfile (handles preserved on edit)", async () => {
    renderProfile();
    fireEvent.click(screen.getByText("編輯"));
    fireEvent.change(screen.getByLabelText("顯示名稱"), { target: { value: "新名稱" } });
    fireEvent.click(screen.getByText("儲存"));
    await waitFor(() =>
      expect(hoisted.update).toHaveBeenCalledWith({
        display_name: "新名稱",
        categories: ["美容", "科技"],
        social_handles: [{ platform: "Instagram", handle: "@ming", followers: 500, verified: true }],
      }),
    );
  });

  it.each([["", "請輸入顯示名稱。"], ["長".repeat(61), "顯示名稱最多 60 個字。"]])("explains why a name cannot be saved", async (value, message) => {
    renderProfile();
    fireEvent.click(screen.getByText("編輯"));
    fireEvent.change(screen.getByLabelText("顯示名稱"), { target: { value } });
    fireEvent.click(screen.getByText("儲存"));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(hoisted.update).not.toHaveBeenCalled();
  });

  it("links to the creator passport via the level chip", () => {
    renderProfile();
    expect(screen.getByText(/看護照/).closest("a")).toHaveAttribute("href", "/creator/passport");
  });

  it("signs out and redirects to /login", async () => {
    renderProfile();
    fireEvent.click(screen.getByText("登出"));
    await waitFor(() => expect(hoisted.signOut).toHaveBeenCalled());
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/creator/login" });
  });

  it("shows an error and stays in edit mode when save fails", async () => {
    hoisted.update.mockRejectedValueOnce(new Error("network"));
    renderProfile();
    fireEvent.click(screen.getByText("編輯"));
    fireEvent.click(screen.getByText("儲存"));
    expect(await screen.findByText("儲存失敗，請重試")).toBeInTheDocument();
    // still in edit mode → the display-name input is still present
    expect(screen.getByLabelText("顯示名稱")).toBeInTheDocument();
  });

  it("preserves legacy platforms outside the editor defaults on an unrelated edit", async () => {
    const prior = [...hoisted.me.data.social_handles];
    hoisted.me.data.social_handles.push({ platform: "threads", handle: "@oldthreads", followers: 27, verified: false });
    try {
      renderProfile(); fireEvent.click(screen.getByText("編輯"));
      fireEvent.change(screen.getByLabelText("顯示名稱"), { target: { value: "只改名字" } });
      fireEvent.click(screen.getByText("儲存"));
      await waitFor(() => expect(hoisted.update).toHaveBeenCalledWith(expect.objectContaining({ social_handles: [...prior, { platform: "threads", handle: "@oldthreads", followers: 27, verified: false }] })));
    } finally { hoisted.me.data.social_handles = prior; }
  });

  it("does not copy old follower or verification claims to a changed legacy handle", async () => {
    renderProfile(); fireEvent.click(screen.getByText("編輯"));
    fireEvent.change(screen.getByLabelText("Instagram 帳號"), { target: { value: "@newlegacy" } });
    fireEvent.click(screen.getByText("儲存"));
    await waitFor(() => expect(hoisted.update).toHaveBeenCalledWith(expect.objectContaining({ social_handles: [{ platform: "Instagram", handle: "@newlegacy", followers: null, verified: false }] })));
  });

  it("keeps absent optional fields and the order of old handle rows on unrelated edits", async () => {
    const prior = hoisted.me.data.social_handles;
    const raw = [prior[0], { platform: "YouTube", handle: "@video" }, { ...prior[0], handle: "@second" }];
    hoisted.me.data.social_handles = raw as typeof prior;
    try {
      renderProfile(); fireEvent.click(screen.getByText("編輯"));
      fireEvent.change(screen.getByLabelText("顯示名稱"), { target: { value: "保留舊資料" } });
      fireEvent.click(screen.getByText("儲存"));
      await waitFor(() => expect(hoisted.update).toHaveBeenCalledWith(expect.objectContaining({ social_handles: raw })));
    } finally { hoisted.me.data.social_handles = prior; }
  });
});
