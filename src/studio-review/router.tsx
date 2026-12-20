import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, redirect, RouterProvider } from "@tanstack/react-router";
import { StudioWorkspace } from "@/components/studio/StudioWorkspace";
import { StudioSampleWelcome } from "@/components/studio/StudioAccess";
import { StudioReview } from "@/lib/studio/review";
import { I18nProvider } from "@/lib/i18n";
import { createReviewClient } from "./sample";
import "../styles.css";

export function mountReview() {
  // A fresh document starts an empty, tab-local review. A previous sample
  // thread or brand URL cannot resolve in the new in-memory store.
  const initial = new URL(window.location.href);
  if (initial.searchParams.has("c") || initial.searchParams.has("brand")) {
    initial.searchParams.delete("c");
    initial.searchParams.delete("brand");
    window.history.replaceState(window.history.state, "", initial);
  }
  const client = createReviewClient();
  const queryClient = new QueryClient({defaultOptions:{queries:{retry:false, staleTime:Infinity}}});
  const root = createRootRoute();
  const creator = createRoute({
    getParentRoute: () => root,
    path: "/creator",
    validateSearch: (search): { c?: string; brand?: string; resume?: "chat" | "brief" } => ({
      c: typeof search.c === "string" ? search.c : undefined,
      brand: typeof search.brand === "string" ? search.brand : undefined,
      resume: search.resume === "chat" || search.resume === "brief" ? search.resume : undefined,
    }),
    component: function ConversationReview() {
      const { c, brand, resume } = creator.useSearch();
      return <div className="studio conversation"><StudioWorkspace threadId={c} newBrandId={brand} resumePane={resume}/></div>;
    },
  });
  const welcome = createRoute({getParentRoute: () => root, path: "/creator/login", component: StudioSampleWelcome});
  const legacy = createRoute({getParentRoute: () => root, path: "/creator/chats",
    beforeLoad: () => { throw redirect({to:"/creator",replace:true}); }});
  const router = createRouter({routeTree:root.addChildren([creator,welcome,legacy])});
  document.title = "Adfocate · Creator Studio Preview";
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <I18nProvider>
        <QueryClientProvider client={queryClient}>
          <StudioReview.Provider value={client}>
            <RouterProvider router={router}/>
          </StudioReview.Provider>
        </QueryClientProvider>
      </I18nProvider>
    </StrictMode>,
  );
}
