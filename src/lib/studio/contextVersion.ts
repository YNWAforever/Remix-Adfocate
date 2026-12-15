import { apiFetch } from "@/lib/api";

export type StudioContextVersionRequest = (path: string, init?: RequestInit) => Promise<{ context_version?: unknown }>;

/** Reads the server-computed Studio context hash for plan staleness checks. */
export async function fetchStudioContextVersion(request: StudioContextVersionRequest, threadId: string): Promise<string> {
  const response = await request(
    `/studio/threads/${encodeURIComponent(threadId)}/context-version`,
  );
  if (typeof response.context_version !== "string" || !response.context_version.startsWith("studio:")) {
    throw new Error("studio_context_unavailable");
  }
  return response.context_version;
}

export function fetchOwnStudioContextVersion(threadId: string): Promise<string> {
  return fetchStudioContextVersion(apiFetch, threadId);
}
