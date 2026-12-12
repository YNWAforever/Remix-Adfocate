import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./supabase", () => ({
  supabase: { auth: { refreshSession: vi.fn(), getSession: vi.fn(), onAuthStateChange: vi.fn() } },
}));
const { apiFetch, setWorkspaceSlug } = vi.hoisted(() => ({ apiFetch: vi.fn(), setWorkspaceSlug: vi.fn() }));
vi.mock("./api", () => ({ apiFetch, setWorkspaceSlug }));

import { supabase } from "./supabase";
import { finishAuth, bindQueryCacheToAuth } from "./auth-flow";

const navigate = vi.fn();

describe("finishAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/");
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({ data: {}, error: null } as never);
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: "tok" } }, error: null } as never);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "not_staff" }), { status: 403 })));
  });

  it.each([
    ["staff", 200, {}],
    ["staff who still owe a second factor", 403, { code: "mfa_required" }],
  ])("sends %s to the console without creating a creator profile", async (_who, status, body) => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
    const result = await finishAuth(navigate as never);
    expect(fetch).toHaveBeenCalledWith("/api/admin/me", { headers: { Authorization: "Bearer tok" } });
    expect(apiFetch).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({ to: "/admin" });
    expect(result).toEqual({ created: false, onboardingCompleted: false, destination: "/admin" });
  });

  it("continues as a creator when the staff check cannot be reached", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    apiFetch.mockResolvedValueOnce({ created: false }).mockResolvedValueOnce({ onboarding_completed: true });
    await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: "/creator" });
  });

  it("bootstraps, sets the slug, and routes incomplete users to the wizard", async () => {
    apiFetch.mockResolvedValueOnce({ created: true }); // /me/bootstrap
    apiFetch.mockResolvedValueOnce({ onboarding_completed: false }); // /onboarding/status
    const result = await finishAuth(navigate as never);
    expect(setWorkspaceSlug).toHaveBeenCalledWith("demo");
    expect(apiFetch).toHaveBeenCalledWith("/me/bootstrap", expect.objectContaining({ method: "POST" }));
    expect(navigate).toHaveBeenCalledWith({ to: "/creator/onboarding" });
    expect(result).toEqual({ created: true, onboardingCompleted: false, destination: "/creator/onboarding" });
  });

  it("routes already-onboarded users home", async () => {
    apiFetch.mockResolvedValueOnce({ created: false });
    apiFetch.mockResolvedValueOnce({ onboarding_completed: true });
    const result = await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: "/creator" });
    expect(result).toEqual({ created: false, onboardingCompleted: true, destination: "/creator" });
  });

  it("returns an onboarded creator to the requested local work page", async () => {
    window.history.replaceState({}, "", "/creator/login?next=" + encodeURIComponent("/creator/missions/sample?from=profile#requirements"));
    apiFetch.mockResolvedValueOnce({ created: false }).mockResolvedValueOnce({ onboarding_completed: true });
    await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: "/creator/missions/sample?from=profile#requirements" });
  });

  it("carries the safe return through incomplete onboarding", async () => {
    window.history.replaceState({}, "", "/creator/login?next=" + encodeURIComponent("/creator/profile"));
    apiFetch.mockResolvedValueOnce({ created: true }).mockResolvedValueOnce({ onboarding_completed: false });
    await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: "/creator/onboarding", search: { next: "/creator/profile" } });
  });
  it.each(["/creator/academy/track/approved-course#lesson", "/creator/campaigns/current", "/creator/notifications?from=email", "/creator/explore"])("returns to the existing Creator route %s after sign-in", async next => {
    window.history.replaceState({}, "", "/creator/login?next=" + encodeURIComponent(next));
    apiFetch.mockResolvedValueOnce({ created: false }).mockResolvedValueOnce({ onboarding_completed: true });
    await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: next });
  });

  it.each(["https://outside.example/", "//outside.example/", "/\\outside.example/", "/admin", "/auth/callback?code=bad", "/creator/missions/../login", "/%2f%2foutside.example", "/creator/missions/%0d%0aheader"]) ("rejects unsafe return %s", async (next) => {
    window.history.replaceState({}, "", "/creator/login?next=" + encodeURIComponent(next));
    apiFetch.mockResolvedValueOnce({ created: false }).mockResolvedValueOnce({ onboarding_completed: true });
    await finishAuth(navigate as never);
    expect(navigate).toHaveBeenCalledWith({ to: "/creator" });
  });

  it("throws (and does not navigate) when the session refresh fails", async () => {
    apiFetch.mockResolvedValueOnce({ created: true });
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({ data: {}, error: { message: "refresh failed" } } as never);
    await expect(finishAuth(navigate as never)).rejects.toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});

type AuthHandler = Parameters<typeof supabase.auth.onAuthStateChange>[0];

/** Binds a stub client and returns a way to drive the auth events by hand. */
function bind() {
  let handler!: AuthHandler;
  const unsubscribe = vi.fn();
  vi.mocked(supabase.auth.onAuthStateChange).mockImplementation((cb) => {
    handler = cb;
    return { data: { subscription: { unsubscribe } } } as never;
  });
  const queryClient = { clear: vi.fn() };
  const dispose = bindQueryCacheToAuth(queryClient as never);
  return {
    queryClient,
    dispose,
    unsubscribe,
    emit: (event: string, userId: string | null) =>
      handler(event as never, (userId ? { user: { id: userId } } : null) as never),
  };
}

describe("bindQueryCacheToAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clears the cache when a different creator signs in on the same tab", () => {
    const { emit, queryClient } = bind();
    emit("INITIAL_SESSION", "creator-a");
    emit("SIGNED_IN", "creator-b");
    expect(queryClient.clear).toHaveBeenCalledTimes(1);
  });

  it("keeps the cache on a token refresh for the same user", () => {
    const { emit, queryClient } = bind();
    emit("INITIAL_SESSION", "creator-a");
    emit("TOKEN_REFRESHED", "creator-a");
    emit("SIGNED_IN", "creator-a");
    expect(queryClient.clear).not.toHaveBeenCalled();
  });

  it("clears the cache on sign-out", () => {
    const { emit, queryClient } = bind();
    emit("INITIAL_SESSION", "creator-a");
    emit("SIGNED_OUT", null);
    expect(queryClient.clear).toHaveBeenCalledTimes(1);
  });

  it("does not clear on the initial session of a fresh page load", () => {
    const { emit, queryClient } = bind();
    emit("INITIAL_SESSION", "creator-a");
    expect(queryClient.clear).not.toHaveBeenCalled();
  });

  it("unsubscribes when disposed", () => {
    const { dispose, unsubscribe } = bind();
    dispose();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
