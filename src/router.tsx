import { createRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";
import { ApiError } from "./lib/api";
import { bindQueryCacheToAuth } from "./lib/auth-flow";

export const queryClient = new QueryClient({
  defaultOptions: { queries: {
    staleTime: 30_000,
    // One more try for a passing failure; something that doesn't exist won't appear on a second ask.
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError && error.status === 404),
  } },
});

bindQueryCacheToAuth(queryClient);

// Same branded loader as index.html's static first paint (its .boot styles live there),
// shown while a route's code or beforeLoad is still pending.
function RoutePending() {
  return <div className="boot" role="status" aria-label="Loading Adfocate"><img src="/brand/adfocate-logo-color.png" alt="" width={148} height={38} /><span className="boot-bar" /></div>;
}

export const router = createRouter({ routeTree, context: { queryClient }, defaultPendingComponent: RoutePending, defaultPendingMs: 300 });

declare module "@tanstack/react-router" {
  interface Register { router: typeof router; }
}
