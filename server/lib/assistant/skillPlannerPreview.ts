import type { AssistantProvider } from "./chat.js";

const ACTOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SkillPlannerPreviewProviders = Readonly<{
  planner: AssistantProvider;
  executor: AssistantProvider;
}>;

export type SkillPlannerPreviewRuntime = Readonly<{
  planner: AssistantProvider;
  executor: AssistantProvider;
  allows: (workspaceId: string, creatorId: string) => boolean;
}>;

function actorKey(workspaceId: string, creatorId: string): string {
  return `${workspaceId.trim().toLowerCase()}:${creatorId.trim().toLowerCase()}`;
}

/** Allowlist format is comma-separated workspaceUuid:creatorUuid pairs. Any bad pair closes the gate. */
export function parseSkillPlannerPreviewActors(raw: string | undefined): ReadonlySet<string> | null {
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
 * Admits an internal Skill Planner preview only on a Vercel preview deployment with an explicit
 * switch and exact workspace/creator pairs. Providers must be composed and injected by the host.
 * This module never creates a provider, reads model keys or sends creator data to an external service.
 */
export function createSkillPlannerPreviewRuntime(
  env: NodeJS.ProcessEnv = process.env,
  providers?: SkillPlannerPreviewProviders,
): SkillPlannerPreviewRuntime | null {
  if (env.VERCEL_ENV !== "preview" || env.STUDIO_SKILL_PLANNER_PREVIEW !== "true") return null;
  const allowed = parseSkillPlannerPreviewActors(env.STUDIO_SKILL_PLANNER_PREVIEW_ACTORS);
  if (!allowed) {
    console.warn("[skill-plan-preview] disabled: actors_invalid");
    return null;
  }
  if (!providers?.planner || !providers.executor) {
    console.warn("[skill-plan-preview] disabled: provider_not_configured");
    return null;
  }
  return Object.freeze({
    planner: providers.planner,
    executor: providers.executor,
    allows(workspaceId: string, creatorId: string) {
      return Boolean(workspaceId && creatorId && allowed.has(actorKey(workspaceId, creatorId)));
    },
  });
}
