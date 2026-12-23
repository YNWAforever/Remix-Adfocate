import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MyMission } from "@/lib/queries/kocmax";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, params, hash, children }: { to: string; params?: Record<string, string>; hash?: string; children: React.ReactNode }) => {
      const href = to.replace("$missionSlug", params?.missionSlug ?? "").replace("$submissionId", params?.submissionId ?? "") + (hash ? `#${hash}` : "");
      return <a href={href}>{children}</a>;
    },
  };
});

const hoisted = vi.hoisted(() => ({
  my: {
    data: [
      { id: "a", status: "joined", content_urls: [], points_awarded: 0, created_at: "", missions: { slug: "m1", title: "進行任務", points_reward: 100, mission_type: "ugc" } },
      { id: "b", status: "submitted", content_urls: [], points_awarded: 0, created_at: "", missions: { slug: "m2", title: "審批任務", points_reward: 200, mission_type: "ugc" } },
      { id: "c", status: "approved", content_urls: [], points_awarded: 300, created_at: "", missions: { slug: "m3", title: "完成任務", points_reward: 300, mission_type: "ugc" } },
    ] as MyMission[],
    isLoading: false,
  },
}));
vi.mock("@/lib/queries/kocmax", () => ({ useMyMissions: () => hoisted.my }));

import { Route } from "./_app.creator.my-work.index";
vi.spyOn(Route, "useParams").mockReturnValue({ slug: "demo" } as never);

function renderMy() {
  const C = Route.options.component as React.ComponentType;
  return render(<QueryClientProvider client={new QueryClient()}><C /></QueryClientProvider>);
}

describe("My Missions", () => {
  it("groups submissions under status headings", () => {
    renderMy();
    expect(screen.getByText("進行中")).toBeInTheDocument();
    expect(screen.getByText("作品審核中")).toBeInTheDocument();
    expect(screen.getByText("已通過")).toBeInTheDocument();
    expect(screen.getByText("進行任務")).toBeInTheDocument();
    expect(screen.getByText("完成任務")).toBeInTheDocument();
  });

  it("links active joined work to its submission workspace and keeps legacy links unchanged", () => {
    hoisted.my.data = [
      {
        id: "active-sub", status: "joined", creator_workflow_mode: "active_workspace", active_workflow_id: "wf-1",
        content_urls: [], points_awarded: 0, created_at: "",
        missions: { slug: "active", title: "Active mission", points_reward: 100, mission_type: "ugc", creator_workflow_mode: "active_workspace" },
      },
      {
        id: "legacy-sub", status: "joined", creator_workflow_mode: "legacy", active_workflow_id: null,
        content_urls: [], points_awarded: 0, created_at: "",
        missions: { slug: "legacy", title: "Legacy mission", points_reward: 100, mission_type: "ugc", creator_workflow_mode: "legacy" },
      },
    ];
    renderMy();
    expect(screen.getByRole("link", { name: /Active mission/ })).toHaveAttribute("href", "/creator/my-work/active-sub");
    expect(screen.getByRole("link", { name: /Legacy mission/ })).toHaveAttribute("href", "/creator/missions/legacy#my-submission");
  });

  it("keeps application, work review, and expired outcomes in distinct groups", () => {
    hoisted.my.data = [
      { id: "applied", status: "applied", content_urls: [], points_awarded: 0, created_at: "", missions: { slug: "m1", title: "Applied mission", points_reward: 100, mission_type: "application" } },
      { id: "submitted", status: "submitted", content_urls: [], points_awarded: 0, created_at: "", missions: { slug: "m2", title: "Submitted mission", points_reward: 100, mission_type: "ugc" } },
      { id: "expired", status: "expired", content_urls: [], points_awarded: 0, created_at: "", missions: { slug: "m3", title: "Expired mission", points_reward: 100, mission_type: "ugc" } },
    ] as MyMission[];
    renderMy();
    expect(screen.getByRole("heading", { name: "申請待審" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "作品審核中" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "已過期" })).toBeInTheDocument();
    const expiredSection = screen.getByRole("heading", { name: "已過期" }).closest("section")!;
    expect(within(expiredSection).queryByText("100 積分")).not.toBeInTheDocument();
  });

  it("keeps the workspace link for an active mission after review", () => {
    hoisted.my.data = [{
      id: "active-approved", status: "approved", creator_workflow_mode: "active_workspace", active_workflow_id: "wf-1",
      content_urls: [], points_awarded: 100, created_at: "",
      missions: { slug: "active", title: "Active approved", points_reward: 100, mission_type: "ugc", creator_workflow_mode: "active_workspace" },
    }];
    renderMy();
    expect(screen.getByRole("link", { name: /Active approved/ })).toHaveAttribute("href", "/creator/my-work/active-approved");
  });
});
