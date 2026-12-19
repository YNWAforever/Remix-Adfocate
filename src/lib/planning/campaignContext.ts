import { isPlanningScope, type PlanningScope } from "./contracts.js";

export const CAMPAIGN_CONTEXT_SCHEMA_VERSION = 1 as const;

export const CAMPAIGN_CONTEXT_LIMITS = Object.freeze({
  id: 120,
  title: 80,
  objective: 240,
  audience: 160,
  channels: 4,
  channel: 32,
  deliverables: 6,
  deliverable: 60,
  keyFacts: 6,
  keyFact: 180,
});

const MAX_REVISION = 1_000_000;

export type CampaignContextDraft = {
  title: string;
  objective: string;
  audience: string;
  channels: string[];
  deliverables: string[];
  keyFacts: string[];
  deadline: string | null;
};

export type CampaignContext = Readonly<{
  schemaVersion: typeof CAMPAIGN_CONTEXT_SCHEMA_VERSION;
  scope: PlanningScope;
  id: string;
  revision: number;
  title: string;
  objective: string;
  audience: string;
  channels: readonly string[];
  deliverables: readonly string[];
  keyFacts: readonly string[];
  deadline: string | null;
  contextVersion: string;
  updatedAt: string;
}>;

/** Minimal bounded projection allowed to reach an explicitly injected planner provider. */
export type CampaignContextProjection = Readonly<{
  title: string;
  objective: string;
  audience: string;
  channels: readonly string[];
  deliverables: readonly string[];
  keyFacts: readonly string[];
  deadline: string | null;
}>;

function flattenText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max);
}

function requiredText(value: unknown, max: number, code: string): string {
  const text = flattenText(value, max);
  if (!text) throw new Error(code);
  return text;
}

function normalizedList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    const text = flattenText(item, maxLength);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length === maxItems) break;
  }
  return result;
}

function normalizedDeadline(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new Error("campaign_context_deadline_invalid");
  const deadline = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error("campaign_context_deadline_invalid");
  const parsed = Date.parse(`${deadline}T00:00:00.000Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== deadline) {
    throw new Error("campaign_context_deadline_invalid");
  }
  return deadline;
}

function normalizedTimestamp(value: unknown): string {
  if (typeof value !== "string") throw new Error("campaign_context_timestamp_invalid");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("campaign_context_timestamp_invalid");
  return new Date(parsed).toISOString();
}

function normalizedRevision(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_REVISION) {
    throw new Error("campaign_context_revision_invalid");
  }
  return value;
}

function shortFingerprint(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
    second = ((second << 13) | (second >>> 19)) >>> 0;
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

/** Normalizes creator-entered fields and bounds every list before storage or prompt use. */
export function normalizeCampaignDraft(input: CampaignContextDraft): CampaignContextDraft {
  return {
    title: requiredText(input.title, CAMPAIGN_CONTEXT_LIMITS.title, "campaign_context_title_required"),
    objective: requiredText(input.objective, CAMPAIGN_CONTEXT_LIMITS.objective, "campaign_context_objective_required"),
    audience: requiredText(input.audience, CAMPAIGN_CONTEXT_LIMITS.audience, "campaign_context_audience_required"),
    channels: normalizedList(input.channels, CAMPAIGN_CONTEXT_LIMITS.channels, CAMPAIGN_CONTEXT_LIMITS.channel),
    deliverables: normalizedList(input.deliverables, CAMPAIGN_CONTEXT_LIMITS.deliverables, CAMPAIGN_CONTEXT_LIMITS.deliverable),
    keyFacts: normalizedList(input.keyFacts, CAMPAIGN_CONTEXT_LIMITS.keyFacts, CAMPAIGN_CONTEXT_LIMITS.keyFact),
    deadline: normalizedDeadline(input.deadline),
  };
}

/**
 * Immutable, scope-bound campaign context shared by Creator Studio and Buyer OS.
 * contextVersion is a deterministic change detector for UI and planner tests, not an authorization token.
 */
export function createCampaignContext(input: CampaignContextDraft & {
  scope: PlanningScope;
  id: string;
  revision: number;
  updatedAt: string;
}): CampaignContext {
  if (!isPlanningScope(input.scope)) throw new Error("campaign_context_scope_invalid");
  const id = requiredText(input.id, CAMPAIGN_CONTEXT_LIMITS.id, "campaign_context_id_invalid");
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id)) throw new Error("campaign_context_id_invalid");
  const revision = normalizedRevision(input.revision);
  const updatedAt = normalizedTimestamp(input.updatedAt);
  const draft = normalizeCampaignDraft(input);
  const stable = {
    schemaVersion: CAMPAIGN_CONTEXT_SCHEMA_VERSION,
    scope: input.scope,
    id,
    revision,
    title: draft.title,
    objective: draft.objective,
    audience: draft.audience,
    channels: draft.channels,
    deliverables: draft.deliverables,
    keyFacts: draft.keyFacts,
    deadline: draft.deadline,
  };
  const contextVersion = `campaign:${input.scope}:${shortFingerprint(JSON.stringify(stable))}`;
  return Object.freeze({
    ...stable,
    channels: Object.freeze([...draft.channels]),
    deliverables: Object.freeze([...draft.deliverables]),
    keyFacts: Object.freeze([...draft.keyFacts]),
    contextVersion,
    updatedAt,
  });
}

export function assertCampaignContextScope(campaign: CampaignContext, scope: PlanningScope): void {
  if (campaign.scope !== scope) throw new Error("campaign_context_scope_mismatch");
}

export function projectCampaignContextForPlanner(campaign: CampaignContext): CampaignContextProjection {
  return Object.freeze({
    title: campaign.title,
    objective: campaign.objective,
    audience: campaign.audience,
    channels: Object.freeze([...campaign.channels]),
    deliverables: Object.freeze([...campaign.deliverables]),
    keyFacts: Object.freeze([...campaign.keyFacts]),
    deadline: campaign.deadline,
  });
}
