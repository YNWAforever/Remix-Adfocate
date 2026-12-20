import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, getWorkspaceSlug } from "@/lib/api";
import type { StudioDetail, StudioThread } from "./types";
import type { CreatorGrowthOverview } from "./growthCoach";
import { useStudioReview } from "./review";
export const studioKeys = { threads: ["studio", "threads"] as const, badges: ["studio", "badges"] as const, growth: ["studio", "growth-overview"] as const, detail: (id: string) => ["studio", "thread", id] as const };
export function useStudioGrowthOverview(enabled: boolean, owner?: string) {
  const request = useStudioReview()?.request ?? apiFetch;
  return useQuery({
    queryKey: [...studioKeys.growth, getWorkspaceSlug(), owner],
    queryFn: () => request<CreatorGrowthOverview>("/studio/growth-overview"),
    enabled: enabled && Boolean(owner), staleTime: 30_000, retry: false,
  });
}
export function useStudioThreads(page = 0, enabled = true, brandId?: string | null, owner?: string, search = "") {
  const request = useStudioReview()?.request ?? apiFetch;
  const query = search.trim();
  return useQuery({
    queryKey: [...studioKeys.threads, getWorkspaceSlug(), owner, page, brandId ?? null, query],
    queryFn: () => request<{ threads: StudioThread[]; nextPage: number | null }>(`/studio/threads?page=${page}${brandId ? "&brand=" + encodeURIComponent(brandId) : ""}${query ? "&q=" + encodeURIComponent(query) : ""}`),
    enabled,
  });
}
export function useStudioBadges() { return useQuery({ queryKey: studioKeys.badges, queryFn: () => apiFetch<{ badges: Array<{ id: string }> }>("/studio/badges") }); }
export function useStudioThread(id: string, owner?: string) {
  const request = useStudioReview()?.request ?? apiFetch;
  return useQuery({ queryKey: [...studioKeys.detail(id), getWorkspaceSlug(), owner],
    queryFn: () => request<StudioDetail>(`/studio/threads/${id}`), enabled: Boolean(id && owner) });
}
export type StudioCommand = { action: "create_thread" | "add_source" | "revoke_source" | "save_brief" | "share_brief"; requestId: string; payload: Record<string, unknown> };
export function useStudioCommand<T>() {
  const client = useQueryClient();
  const request = useStudioReview()?.request ?? apiFetch;
  return useMutation({ mutationFn: (input: StudioCommand) => request<{ result: T }>("/studio/commands", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: ["studio"] });
      if (typeof input.payload.submissionId === "string") await client.invalidateQueries({ queryKey: ["active-mission", input.payload.submissionId] });
    }, retry: false });
}

// Renames one thread only. The server rechecks ownership and leaves the
// optimistic `revision` untouched, so this cannot invalidate a brief save.
export function useRefreshThreadTitle() {
  const client = useQueryClient();
  const request = useStudioReview()?.request ?? apiFetch;
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      request<{ id: string; title: string }>(`/studio/threads/${id}/title`, {
        method: "PUT", body: JSON.stringify({ title }),
      }),
    onSuccess: async (_data, input) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: studioKeys.detail(input.id) }),
        client.invalidateQueries({ queryKey: studioKeys.threads }),
      ]);
    },
    retry: false,
  });
}
