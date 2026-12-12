import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, getWorkspaceSlug } from "@/lib/api";
import type { StudioDetail, StudioThread } from "./types";
export const studioKeys = { threads: ["studio", "threads"] as const, badges: ["studio", "badges"] as const, detail: (id: string) => ["studio", "thread", id] as const };
export function useStudioThreads(page = 0, enabled = true, brandId?: string | null, owner?: string) {
  return useQuery({
    queryKey: [...studioKeys.threads, getWorkspaceSlug(), owner, page, brandId ?? null],
    queryFn: () => apiFetch<{ threads: StudioThread[]; nextPage: number | null }>(`/studio/threads?page=${page}${brandId ? "&brand=" + encodeURIComponent(brandId) : ""}`),
    enabled,
  });
}
export function useStudioBadges() { return useQuery({ queryKey: studioKeys.badges, queryFn: () => apiFetch<{ badges: Array<{ id: string }> }>("/studio/badges") }); }
export function useStudioThread(id: string, owner?: string) {
  return useQuery({ queryKey: [...studioKeys.detail(id), getWorkspaceSlug(), owner],
    queryFn: () => apiFetch<StudioDetail>(`/studio/threads/${id}`), enabled: Boolean(id && owner) });
}
export type StudioCommand = { action: "create_thread" | "add_source" | "revoke_source" | "save_brief" | "share_brief"; requestId: string; payload: Record<string, unknown> };
export function useStudioCommand<T>() {
  const client = useQueryClient();
  return useMutation({ mutationFn: (input: StudioCommand) => apiFetch<{ result: T }>("/studio/commands", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: ["studio"] });
      if (typeof input.payload.submissionId === "string") await client.invalidateQueries({ queryKey: ["active-mission", input.payload.submissionId] });
    }, retry: false });
}
