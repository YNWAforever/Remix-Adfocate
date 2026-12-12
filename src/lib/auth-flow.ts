import type { useNavigate } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { apiFetch, setWorkspaceSlug } from "./api";
import { resolveWorkspace } from "./workspace";
import { safeCreatorReturn } from "./authFeedback";

type Navigate = ReturnType<typeof useNavigate>;

export type FinishAuthResult = {
  created: boolean;
  onboardingCompleted: boolean;
  destination: string;
};

export { safeCreatorReturn } from "./authFeedback";

export function authRedirectUrl(path: "/auth/callback" | "/auth/reset-password") {
  const url = new URL(path, window.location.origin);
  const params = new URLSearchParams(window.location.search);
  const next = safeCreatorReturn(params.get("next"));
  if (next) url.searchParams.set("next", next);
  const ref = params.get("ref");
  if (ref) url.searchParams.set("ref", ref);
  return url.href;
}

/**
 * Shared post-auth branch, invoked from BOTH the inline WhatsApp verify handler
 * and the redirect callback. Sends staff to the console; otherwise bootstraps the
 * creator, refreshes the session, then
 * routes to the wizard (onboarding incomplete) or home. Throws on any failure so
 * callers can surface a recoverable error state.
 */
/**
 * Whether the signed-in account is staff. /api/admin/me answers 200 for staff, and 403
 * mfa_required for staff who still owe a second factor; anything else (not staff, no
 * session, network failure) is treated as a creator so creator sign-in never breaks.
 */
async function isStaffSession(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return false;
    const res = await fetch("/api/admin/me", { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 200) return true;
    if (res.status !== 403) return false;
    const body = (await res.json().catch(() => null)) as { code?: string } | null;
    return body?.code === "mfa_required";
  } catch {
    return false;
  }
}

export async function finishAuth(navigate: Navigate): Promise<FinishAuthResult> {
  // Staff sign in on the same page as creators. Send them to the staff console without
  // creating a creator profile for their account.
  if (await isStaffSession()) {
    navigate({ to: "/admin" });
    return { created: false, onboardingCompleted: false, destination: "/admin" };
  }
  const slug = resolveWorkspace();
  setWorkspaceSlug(slug);
  const ref = new URLSearchParams(window.location.search).get("ref") ?? undefined;
  const bootstrap = await apiFetch<{ created: boolean }>("/me/bootstrap", {
    method: "POST",
    body: JSON.stringify({ slug, ref }),
  });

  const { error } = await supabase.auth.refreshSession();
  if (error) throw error;

  const status = await apiFetch<{ onboarding_completed: boolean }>("/onboarding/status");
  const next = safeCreatorReturn(new URLSearchParams(window.location.search).get("next"));
  const destination = status.onboarding_completed ? next ?? "/creator" : "/creator/onboarding";
  if (!status.onboarding_completed && next) navigate({ to: "/creator/onboarding", search: { next } });
  else navigate({ to: destination });
  return {
    created: bootstrap.created,
    onboardingCompleted: status.onboarding_completed,
    destination,
  };
}

/** User whose data currently populates the query cache; null once signed out. */
let cachedUserId: string | null = null;

/**
 * Single choke point that ties the query cache to the Supabase session: every
 * identity change (sign-in, sign-out, or a new user replacing another in the
 * same tab — /login is reachable while still authenticated) wipes the cache, so
 * no account can ever read the previous account's balance, notifications or
 * ["me"]. Keyed on the user id rather than the event so a routine hourly token
 * refresh keeps its cache instead of triggering a refetch storm; INITIAL_SESSION
 * only records the id, because the cache is empty on a fresh page load.
 *
 * The client is passed in rather than imported: router.tsx already reaches
 * auth-flow through the generated route tree, so importing back would cycle.
 */
export function bindQueryCacheToAuth(queryClient: QueryClient): () => void {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id ?? null;
    if (event === "INITIAL_SESSION") {
      cachedUserId = userId;
      return;
    }
    if (userId === cachedUserId) return;
    cachedUserId = userId;
    queryClient.clear();
  });
  return () => data.subscription.unsubscribe();
}
