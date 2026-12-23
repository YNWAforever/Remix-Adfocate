import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as api from "@/lib/api";
import * as queries from "./kocmax";
import { I18nProvider } from "@/lib/i18n";

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function retryingWrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => vi.restoreAllMocks());

describe("useMissions", () => {
  it("fetches missions for the current workspace", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValue({ missions: [{ id: "1", title: "T" }] });
    const { result } = renderHook(() => queries.useMissions(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.length).toBe(1);
    expect(api.apiFetch).toHaveBeenCalledWith("/missions");
  });
});

describe("useMissionMatch", () => {
  const list = [{ id: "m1", rationale: "範本一" }, { id: "m2", rationale: "範本二" }];
  const respond = (rationales: () => Promise<unknown>) =>
    vi.spyOn(api, "apiFetch").mockImplementation(((path: string) =>
      path === "/match/rationales" ? rationales() : Promise.resolve({ matches: list })) as typeof api.apiFetch);

  it("shows the list before the AI wording arrives, then swaps the wording in", async () => {
    let arrive!: (value: unknown) => void;
    respond(() => new Promise((resolve) => { arrive = resolve; }));
    const { result } = renderHook(() => queries.useMissionMatch(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(list));
    expect(result.current.isLoading).toBe(false);
    await act(async () => { arrive({ rationales: { m1: { source: "範本一", text: "AI 一" } } }); });
    await waitFor(() => expect(result.current.data?.map((m) => m.rationale)).toEqual(["AI 一", "範本二"]));
  });

  it("ignores wording made from a different reason than the one on the card", async () => {
    const spy = respond(() => Promise.resolve({ rationales: {
      m1: { source: "🔒 升級至 L2 解鎖", text: "升級後即可參加" }, m2: { source: "範本二", text: "AI 二" },
    } }));
    const { result } = renderHook(() => queries.useMissionMatch(), { wrapper });
    await waitFor(() => expect(result.current.data?.map((m) => m.rationale)).toEqual(["範本一", "AI 二"]));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("keeps the standard reasons, without an error or a retry, when the AI wording fails", async () => {
    const rationales = vi.fn(() => Promise.reject(new Error("down")));
    respond(rationales);
    const { result } = renderHook(() => queries.useMissionMatch(), { wrapper: retryingWrapper });
    await waitFor(() => expect(rationales).toHaveBeenCalled());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(result.current.data).toEqual(list);
    expect(result.current.isError).toBe(false);
    expect(rationales).toHaveBeenCalledTimes(1);
  });

  it("does not ask for AI wording when there are no missions", async () => {
    const spy = vi.spyOn(api, "apiFetch").mockResolvedValue({ matches: [] });
    const { result } = renderHook(() => queries.useMissionMatch(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not ask for the Chinese AI wording in English", async () => {
    localStorage.setItem("lang", "en");
    try {
      const spy = respond(() => Promise.resolve({ rationales: {} }));
      const { result } = renderHook(() => queries.useMissionMatch(), { wrapper: ({ children }) => wrapper({ children: <I18nProvider>{children}</I18nProvider> }) });
      await waitFor(() => expect(spy).toHaveBeenCalledWith("/match?lang=en"));
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(spy).not.toHaveBeenCalledWith("/match/rationales");
    } finally { localStorage.removeItem("lang"); }
  });
});

describe("useUpdateProfile", () => {
  it("PUTs a stringified body to /me/profile", async () => {
    const spy = vi.spyOn(api, "apiFetch").mockResolvedValue({ id: "u1" });
    const { result } = renderHook(() => queries.useUpdateProfile(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ display_name: "X", categories: ["美容"] });
    });
    expect(spy).toHaveBeenCalledWith("/me/profile", {
      method: "PUT",
      body: JSON.stringify({ display_name: "X", categories: ["美容"] }),
    });
  });
});

describe("useMyPassport", () => {
  it("fetches the passport from /me/passport", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValue({
      level: "L1",
      xp: 600,
      scores: { influence: 50, reliability: null, content: null, brandSafety: null },
      badges: ["level_l1"],
    });
    const { result } = renderHook(() => queries.useMyPassport(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.apiFetch).toHaveBeenCalledWith("/me/passport");
    expect(result.current.data?.badges).toContain("level_l1");
  });
});

describe("social trust queries", () => {
  it("fetches social trust accounts from /social/accounts", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValueOnce({ accounts: [] });
    const { result } = renderHook(() => queries.useSocialAccounts(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.apiFetch).toHaveBeenCalledWith("/social/accounts");
  });

  it("scans a social account through /social/accounts/:id/scan", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValueOnce({
      account: { id: "acc-1" },
      labels: ["API-synced", "Ownership not verified"],
    });
    const { result } = renderHook(() => queries.useScanSocialAccount(), { wrapper });
    result.current.mutate("acc-1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.apiFetch).toHaveBeenCalledWith("/social/accounts/acc-1/scan", { method: "POST" });
  });

  it("fetches a public passport by token", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValueOnce({
      creator: { displayName: "KOC", avatarUrl: null, level: "L1", xp: 500 },
      scores: { influence: 50, reliability: null, content: null, brandSafety: null },
      badges: [],
      socialTrustBadges: ["social_scan_connected"],
    });
    const { result } = renderHook(() => queries.usePublicPassport("token-1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.apiFetch).toHaveBeenCalledWith("/public/passports/token-1");
  });
});
