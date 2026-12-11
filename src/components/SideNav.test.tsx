import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// SideNav renders <NotificationBadge/> (which calls useUnreadCount) on the alerts item;
// stub the hook so the component renders without a QueryClientProvider in this unit test.
vi.mock("@/lib/queries/kocmax", () => ({ useUnreadCount: () => ({ data: 0 }) }));
import { RouterProvider, createRouter, createRootRoute, createRoute, createMemoryHistory } from "@tanstack/react-router";
import { I18nProvider } from "@/lib/i18n";
import { SideNav } from "./SideNav";

// Force zh locale so labels match the zh dict values regardless of jsdom navigator.language
beforeEach(() => {
  localStorage.setItem("lang", "zh");
});

function renderNav() {
  const root = createRootRoute({ component: () => <SideNav /> });
  const index = createRoute({ getParentRoute: () => root, path: "/", component: () => null });
  const router = createRouter({ routeTree: root.addChildren([index]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  return render(<I18nProvider><RouterProvider router={router as never} /></I18nProvider>);
}

describe("SideNav", () => {
  it("renders all navigation destinations", async () => {
    renderNav();
    for (const label of ["主頁", "任務", "我的任務", "通知", "積分兌換", "錢包", "探索"]) {
      await waitFor(() => expect(screen.getByText(label)).toBeInTheDocument());
    }
  });

  it("renders correct hrefs for each nav item", async () => {
    renderNav();
    const expected = [
      { label: "主頁", href: "/creator" },
      { label: "任務", href: "/creator/missions" },
      { label: "我的任務", href: "/creator/my-work" },
      { label: "通知", href: "/creator/notifications" },
      { label: "積分兌換", href: "/creator/rewards" },
      { label: "錢包", href: "/creator/wallet" },
      { label: "探索", href: "/creator/explore" },
    ];
    for (const { label, href } of expected) {
      await waitFor(() => {
        const el = screen.getByText(label);
        const link = el.closest("a");
        expect(link).not.toBeNull();
        expect(link!.getAttribute("href")).toBe(href);
      });
    }
  });

  it("renders the language toggle in its footer", async () => {
    renderNav();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /切換語言|switch language/i })).toBeInTheDocument(),
    );
  });
});
