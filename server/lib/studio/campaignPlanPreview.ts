import type { SupabaseClient } from "@supabase/supabase-js";

const ACTOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CampaignPlanPreviewClient = Pick<SupabaseClient, "from" | "rpc">;

export type CampaignPlanPreviewRuntime = Readonly<{
  client: CampaignPlanPreviewClient;
  allows: (workspaceId: string, creatorId: string) => boolean;
}>;

function actorKey(workspaceId: string, creatorId: string): string {
  return `${workspaceId.trim().toLowerCase()}:${creatorId.trim().toLowerCase()}`;
}

/** Allowlist format is comma-separated workspaceUuid:creatorUuid pairs. Any bad pair closes the gate. */
export function parseCampaignPlanPreviewActors(raw: string | undefined): ReadonlySet<string> | null {
  if (!raw?.trim()) return null;
  const entries = raw.split(",").map(value => value.trim()).filter(Boolean);
  if (!entries.length || entries.length > 100) return null;
  const allowed = new Set<string>();
  for (const entry of entries) {
    const parts = entry.split(":").map(value => value.trim());
    if (parts.length !== 2 || !ACTOR_UUID.test(parts[0]) || !ACTOR_UUID.test(parts[1])) return null;
    const key = actorKey(parts[0], parts[1]);
    if (allowed.has(key)) return null;
    allowed.add(key);
  }
  return allowed;
}

/**
 * Admits the internal campaign plan preview only on a Vercel preview deployment with an explicit
 * switch and exact workspace/creator pairs. The database client must be composed and injected by
 * the host. This module never creates a client or changes production entrypoints.
 */
export function createCampaignPlanPreviewRuntime(
  env: NodeJS.ProcessEnv = process.env,
  client?: CampaignPlanPreviewClient | null,
): CampaignPlanPreviewRuntime | null {
  if (env.VERCEL_ENV !== "preview" || env.STUDIO_CAMPAIGN_PLAN_PREVIEW !== "true") return null;
  const allowed = parseCampaignPlanPreviewActors(env.STUDIO_CAMPAIGN_PLAN_PREVIEW_ACTORS);
  if (!allowed) {
    console.warn("[campaign-plan-preview] disabled: actors_invalid");
    return null;
  }
  if (!client || typeof client.from !== "function" || typeof client.rpc !== "function") {
    console.warn("[campaign-plan-preview] disabled: client_not_configured");
    return null;
  }
  return Object.freeze({
    client,
    allows(workspaceId: string, creatorId: string) {
      return Boolean(workspaceId && creatorId && allowed.has(actorKey(workspaceId, creatorId)));
    },
  });
}
