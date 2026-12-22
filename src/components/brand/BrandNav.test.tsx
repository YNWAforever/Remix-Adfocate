import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createRouter, createRootRoute, createRoute, createMemoryHistory } from "@tanstack/react-router";
import { I18nProvider } from "@/lib/i18n";
import { BrandNav } from "./BrandNav";
import { BrandAuthContext } from "./BrandAuthContext";

const signOut = vi.fn();
beforeEach(() => {
  signOut.mockClear();
  localStorage.setItem("lang", "zh");
});

function renderNav() {
  const root = createRootRoute({ component: () => <BrandNav /> });
  const index = createRoute({ getParentRoute: () => root, path: "/", component: () => null });
  const router = createRouter({ routeTree: root.addChildren([index]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  return render(
    <I18nProvider>
      <BrandAuthContext.Provider value={{
        brand: { email: "brand@example.com", workspaceId: "w1", workspaceName: "Acme", role: "owner" },
        reportAuthError: vi.fn(),
        signOut,
      }}>
        <RouterProvider router={router as never} />
      </BrandAuthContext.Provider>
    </I18nProvider>,
  );
}

describe("BrandNav", () => {
  it("renders a Resources item linking to /brand/resources", async () => {
    renderNav();
    await waitFor(() => {
      const links = screen.getAllByText("資源").map((el) => el.closest("a"));
      expect(links.some((a) => a?.getAttribute("href") === "/brand/resources")).toBe(true);
    });
  });

  it("still renders the existing Overview and Missions items", async () => {
    renderNav();
    await waitFor(() => expect(screen.getAllByText("概覽").length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText("任務").length).toBeGreaterThan(0));
  });

  it("offers sign out in both navigation surfaces", async () => {
    renderNav();
    const buttons = await screen.findAllByRole("button", { name: "登出" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(signOut).toHaveBeenCalledOnce();
  });
});
