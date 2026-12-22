import { supabase } from "@/lib/supabase";
import { AdminRequestError } from "@/lib/admin";
import type { AdminMission, MissionDraftInput, MissionPatch } from "@/lib/admin";

export class BrandAuthError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(message: string, code: string | null = null) {
    super(message);
    this.status = message === "401" ? 401 : 403;
    this.code = code;
  }
}
export type BrandMe = { email: string; workspaceId: string; workspaceName: string; role: "owner" | "member" };
export type BrandMission = {
  id: string; slug: string; title: string; status: string; mission_type: string;
  points_reward: number; cash_reward: number | null; filled: number; quota: number; deadline: string | null;
};
export type BrandResource = {
  id: string; slug: string; kind: string; title: string; excerpt: string | null;
  body?: string; coverImageUrl: string | null; publishedAt: string | null; pinned: boolean; views: number;
};

export const brandKeys = {
  me: () => ["brand-me"] as const,
  missions: (status: string) => ["brand-missions", status] as const,
  mission: (id: string) => ["brand-mission", id] as const,
  resources: (page: number) => ["brand-resources", page] as const,
  resource: (slug: string) => ["brand-resource", slug] as const,
};

async function brandFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`/api/brand${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401 || res.status === 403) {
    const body = await res.json().catch(() => ({})) as { code?: unknown };
    throw new BrandAuthError(String(res.status), typeof body.code === "string" ? body.code : null);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new AdminRequestError(body.error ?? res.statusText, body.code, body.fields, res.status);
  }
  return res.json() as Promise<T>;
}

export const fetchBrandMe = () => brandFetch<{ brand: BrandMe }>("/me");
export const acceptBrand = () => brandFetch<{ brand: BrandMe }>("/accept", { method: "POST" });
export const fetchBrandMissions = (status = "") =>
  brandFetch<{ missions: BrandMission[] }>(`/missions${status ? `?status=${status}` : ""}`);
export const publishBrandMission = (id: string) => brandFetch(`/missions/${id}/publish`, { method: "POST" });
export const closeBrandMission = (id: string) => brandFetch(`/missions/${id}/close`, { method: "POST" });
export const deleteBrandMission = (id: string) => brandFetch(`/missions/${id}`, { method: "DELETE" });
export const fetchBrandMission = (id: string) => brandFetch<{ mission: AdminMission }>(`/missions/${id}`);
export const createBrandMission = (body: MissionDraftInput) =>
  brandFetch<{ mission: AdminMission }>("/missions", { method: "POST", body: JSON.stringify(body) });
export const updateBrandMission = (id: string, patch: MissionPatch) =>
  brandFetch<{ mission: AdminMission }>(`/missions/${id}`, { method: "PUT", body: JSON.stringify(patch) });
export const fetchBrandResources = (page = 1) =>
  brandFetch<{ items: BrandResource[]; page: number; pageSize: number; total: number }>(`/resources?page=${page}`);
export const fetchBrandResource = (slug: string) =>
  brandFetch<{ item: BrandResource }>(`/resources/${slug}`);
