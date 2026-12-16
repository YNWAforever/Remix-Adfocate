export const PLANNING_CAPABILITY_REGISTRY_VERSION = 1 as const;
export const PLANNING_CONTEXT_MANIFEST_VERSION = 1 as const;
export const CREATOR_STUDIO_PLAN_SCOPE = "creator-studio" as const;
export const BUYER_OS_PLAN_SCOPE = "buyer-os" as const;

export type PlanningScope =
  | typeof CREATOR_STUDIO_PLAN_SCOPE
  | typeof BUYER_OS_PLAN_SCOPE;

export type PlanningCapabilitySource = "builtin" | "connected" | "dry-run";
export type PlanningCapabilityEffect = "read";

/** A planner-visible capability. Execution adapters resolve these IDs outside this contract. */
export type PlanningCapability = Readonly<{
  id: string;
  source: PlanningCapabilitySource;
  effect: PlanningCapabilityEffect;
  description: string;
  inputSchema: Readonly<Record<string, unknown>>;
}>;

export type PlanningCapabilityRegistry = Readonly<{
  schemaVersion: typeof PLANNING_CAPABILITY_REGISTRY_VERSION;
  scope: PlanningScope;
  capabilities: readonly PlanningCapability[];
}>;

/** Prompt-safe context metadata. It intentionally carries no source body, memory text or raw history. */
export type PlanningContextMetadata = Readonly<{
  title: string;
  topic: string;
  brandName?: string;
  hasMission: boolean;
  sourceCount: number;
  hasMemoryPreferences: boolean;
}>;

export type PlanningContextManifest = Readonly<{
  schemaVersion: typeof PLANNING_CONTEXT_MANIFEST_VERSION;
  scope: PlanningScope;
  contextVersion: string;
  metadata: PlanningContextMetadata;
}>;

export type ProjectedPlanningCapability = Readonly<{
  id: string;
  source: PlanningCapabilitySource;
  description: string;
}>;

const MAX_CAPABILITY_ID = 200;
const MAX_CAPABILITY_DESCRIPTION = 200;
const MAX_CONTEXT_VERSION = 80;
const CAPABILITY_ID = /^[A-Za-z][A-Za-z0-9_.:]{0,199}$/;
const SOURCES = new Set<PlanningCapabilitySource>(["builtin", "connected", "dry-run"]);
const SCOPES = new Set<PlanningScope>([CREATOR_STUDIO_PLAN_SCOPE, BUYER_OS_PLAN_SCOPE]);

function plainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function flattenText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max);
}

function boundedCount(value: number): number {
  return Number.isFinite(value) ? Math.min(100_000, Math.max(0, Math.floor(value))) : 0;
}

export function isPlanningScope(value: unknown): value is PlanningScope {
  return typeof value === "string" && SCOPES.has(value as PlanningScope);
}

export function createPlanningCapabilityRegistry(input: {
  scope: PlanningScope;
  capabilities: readonly PlanningCapability[];
}): PlanningCapabilityRegistry {
  if (!isPlanningScope(input.scope)) throw new Error("planning_scope_invalid");
  const seen = new Set<string>();
  const capabilities: PlanningCapability[] = [];
  for (const candidate of input.capabilities) {
    if (!plainRecord(candidate)) throw new Error("planning_capability_invalid");
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    if (!id || id.length > MAX_CAPABILITY_ID || !CAPABILITY_ID.test(id)) {
      throw new Error("planning_capability_id_invalid");
    }
    if (seen.has(id)) throw new Error("planning_capability_duplicate");
    seen.add(id);
    if (candidate.effect !== "read") throw new Error("planning_capability_not_read_only");
    if (!SOURCES.has(candidate.source)) throw new Error("planning_capability_source_invalid");
    if (!plainRecord(candidate.inputSchema)) throw new Error("planning_capability_schema_invalid");
    const description = flattenText(candidate.description, MAX_CAPABILITY_DESCRIPTION);
    if (!description) throw new Error("planning_capability_description_invalid");
    capabilities.push(Object.freeze({
      id,
      source: candidate.source,
      effect: "read",
      description,
      inputSchema: candidate.inputSchema,
    }));
  }
  return Object.freeze({
    schemaVersion: PLANNING_CAPABILITY_REGISTRY_VERSION,
    scope: input.scope,
    capabilities: Object.freeze(capabilities),
  });
}

export function planningCapabilityIds(registry: PlanningCapabilityRegistry): Set<string> {
  return new Set(registry.capabilities.map(capability => capability.id));
}

/** Only IDs, sources and bounded descriptions enter the provider prompt. Input schemas stay server-side. */
export function projectPlanningCapabilities(registry: PlanningCapabilityRegistry): ProjectedPlanningCapability[] {
  return registry.capabilities.map(capability => Object.freeze({
    id: capability.id,
    source: capability.source,
    description: capability.description,
  }));
}

export function createPlanningContextManifest(input: {
  scope: PlanningScope;
  contextVersion: string;
  metadata: PlanningContextMetadata;
}): PlanningContextManifest {
  if (!isPlanningScope(input.scope)) throw new Error("planning_scope_invalid");
  const contextVersion = typeof input.contextVersion === "string" ? input.contextVersion.trim() : "";
  if (!contextVersion || contextVersion.length > MAX_CONTEXT_VERSION || /\s/.test(contextVersion)) {
    throw new Error("planning_context_version_invalid");
  }
  const title = flattenText(input.metadata.title, 240);
  const topic = flattenText(input.metadata.topic, 120);
  const brandName = flattenText(input.metadata.brandName, 120);
  const metadata: PlanningContextMetadata = Object.freeze({
    title,
    topic,
    ...(brandName ? { brandName } : {}),
    hasMission: Boolean(input.metadata.hasMission),
    sourceCount: boundedCount(input.metadata.sourceCount),
    hasMemoryPreferences: Boolean(input.metadata.hasMemoryPreferences),
  });
  return Object.freeze({
    schemaVersion: PLANNING_CONTEXT_MANIFEST_VERSION,
    scope: input.scope,
    contextVersion,
    metadata,
  });
}

export function assertPlanningScope(
  registry: PlanningCapabilityRegistry,
  context: PlanningContextManifest,
): void {
  if (registry.scope !== context.scope) throw new Error("planning_scope_mismatch");
}
