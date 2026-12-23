// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect, RouterProvider } from "@tanstack/react-router";
import { expect, it } from "vitest";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The app shell redirects (to login or onboarding) after waiting for /me. On router 1.170.15 a
// redirect that landed after the loading screen, to a page whose code was still downloading,
// crashed React and left a blank page.
it("shows the target of a redirect that outlasts the loading screen", async () => {
  // Without act batching, as in the browser: act hides the crash.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  const root = createRootRoute();
  const layout = createRoute({
    getParentRoute: () => root, id: "_app", component: Outlet,
    beforeLoad: async ({ location }) => {
      if (location.pathname === "/login") return;
      await wait(900);
      throw redirect({ to: "/login" as never });
    },
  });
  const home = createRoute({ getParentRoute: () => layout, path: "/home", component: () => <p>home</p> });
  const login = createRoute({
    getParentRoute: () => layout, path: "/login",
    component: lazyRouteComponent(async () => { await wait(400); return { default: () => <p>login page</p> }; }),
  });
  const router = createRouter({
    routeTree: root.addChildren([layout.addChildren([home, login])]),
    history: createMemoryHistory({ initialEntries: ["/home"] }),
    defaultPendingComponent: () => <p>loading</p>, defaultPendingMs: 300,
  });
  const element = document.createElement("div");
  const errors: unknown[] = [];
  const app = createRoot(element, { onUncaughtError: (error) => errors.push(error) });
  app.render(<RouterProvider router={router as never} />);
  await wait(2500);
  expect(element.textContent).toBe("login page");
  expect(errors).toEqual([]);
  app.unmount();
}, 10_000);
