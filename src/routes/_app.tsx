import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { apiFetch, setWorkspaceSlug, ApiError } from "@/lib/api";
import { resolveWorkspace } from "@/lib/workspace";
import { useWorkspace, type Me } from "@/lib/queries/kocmax";
import { applyTheme } from "@/lib/theme";
import { BottomNav } from "@/components/BottomNav";
import { SideNav } from "@/components/SideNav";
import { AssistantLauncher } from "@/components/assistant/AssistantLauncher";
import { LevelUpModal } from "@/components/LevelUpModal";
import { NotificationToaster } from "@/components/NotificationToaster";
import { ConsentGate } from "@/components/ConsentGate";
import { useI18n } from "@/lib/i18n";
import { STUDIO_SHELL, STUDIO_THREADS } from "@/lib/features";
import { StudioShell } from "@/components/studio/StudioShell";
import { useStudioPageTitle } from "@/components/studio/useStudioPageTitle";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location, context }) => {
    setWorkspaceSlug(resolveWorkspace());
    const { data } = await supabase.auth.getSession();
    const isAuthRoute = location.pathname === "/creator/login" || location.pathname.startsWith("/auth/");
    const isOnboardingRoute = location.pathname.startsWith("/creator/onboarding");
    // Onboarding links to the creator guide and profile; let creators open them mid-setup
    // instead of bouncing straight back (every other app page stays gated).
    const isOnboardingSafeRoute = location.pathname.startsWith("/creator/academy") || location.pathname === "/creator/profile";

    // Onboarding requires a session too — only the login/callback routes are
    // reachable unauthenticated (else a typed /onboarding URL bypasses auth).
    if (!data.session && !isAuthRoute) {
      throw redirect({ to: "/creator/login", search: { next: location.href } });
    }

    // Onboarding gate (defence in depth). Cached read → no per-navigation round-trip.
    if (data.session && !isAuthRoute && !isOnboardingRoute && !isOnboardingSafeRoute) {
      let me: Me | undefined;
      try {
        me = await context.queryClient.ensureQueryData({
          queryKey: ["me"],
          queryFn: () => apiFetch<Me>("/me"),
        });
      } catch (err) {
        // A stale / expired session makes /me return 401 — sign the dead session
        // out and send the user to login, rather than letting the error crash the
        // route into the default "Something went wrong" boundary.
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          await supabase.auth.signOut({ scope: "local" });
          context.queryClient.removeQueries({ queryKey: ["me"] });
          throw redirect({ to: "/creator/login", search: { next: location.href } });
        }
        throw err;
      }
      if (me && me.onboarding_completed === false) {
        throw redirect({ to: "/creator/onboarding", search: { next: location.href } });
      }
    }
  },
  component: Layout,
});

function Layout() {
  const { t } = useI18n();
  const ws = useWorkspace();
  const path = useRouterState({ select: (s) => s.location.pathname });
  useStudioPageTitle(path);
  useEffect(() => { if (ws.data?.theme) applyTheme(ws.data.theme); }, [ws.data]);
  const showNav = !(path === "/creator/login" || path.startsWith("/auth/") || path.startsWith("/creator/onboarding"));
  if (STUDIO_THREADS && /^\/creator(?:\/chats)?\/?$/.test(path)) {
    return <><div className="studio conversation"><Outlet/></div><LevelUpModal/><ConsentGate enabled/><NotificationToaster/></>;
  }
  if (STUDIO_SHELL && showNav) return <><StudioShell><Outlet/></StudioShell><LevelUpModal/><ConsentGate enabled/><NotificationToaster/></>;
  return (
    // pb-36 (not pb-20) reserves room for both the fixed BottomNav (~64px) and the
    // AssistantLauncher FAB stacked above it (bottom-20 + 56px tall) so the FAB never
    // covers the last on-page CTA when scrolled to the bottom. Desktop FAB sits in the
    // corner with SideNav clearance, so it doesn't need the extra reserve.
    <div className={`min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)]${showNav ? " pb-36 lg:pb-0 lg:pl-60" : ""}`}>
      {showNav && (
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:border-2 focus:border-[var(--color-ink)] focus:bg-[var(--color-acid)] focus:px-4 focus:py-2 focus:font-heading focus:font-bold"
        >
          {t("common.skipToMain")}
        </a>
      )}
      {showNav && <SideNav />}
      <main id="main"><Outlet /></main>
      <LevelUpModal />
      <ConsentGate enabled={!(path === "/creator/login" || path.startsWith("/auth/"))} />
      {showNav && <BottomNav />}
      {showNav && <AssistantLauncher />}
      {showNav && <NotificationToaster />}
    </div>
  );
}
