import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { SkillPlanLocale, SkillPlanStep } from "../../../src/lib/studio/skillPlan.js";
import { proposalSigningKey } from "./proposalToken.js";

const DOMAIN = "studio_plan.v1:";
const VERSION = 1;
const KIND = "studio_plan" as const;
const MAX_ID_FIELD = 200;
const MAX_CONTEXT_VERSION = 80;
export const PLAN_TOKEN_TTL_MS = 10 * 60_000;

export type PlanTokenContent = { intent: string; steps: readonly SkillPlanStep[] };

export type PlanTokenPayload = Readonly<{
  v: 1;
  kind: typeof KIND;
  creatorId: string;
  workspaceId: string;
  threadId: string;
  conversationId: string;
  requestId: string;
  executionRequestId: string;
  contextVersion: string;
  messageHash: string;
  locale: SkillPlanLocale;
  planHash: string;
  iat: number;
  exp: number;
}>;

export type SignPlanTokenInput = Readonly<{
  creatorId: string;
  workspaceId: string;
  threadId: string;
  conversationId: string;
  requestId: string;
  contextVersion: string;
  executionRequestId: string;
  message: string;
  locale: SkillPlanLocale;
  plan: PlanTokenContent;
  ttlMs?: number;
}>;

export function planMessageHash(message: string): string {
  return createHash("sha256").update(message, "utf8").digest("hex");
}

export function planContentHash(plan: PlanTokenContent): string {
  const canonical = {
    intent: plan.intent,
    steps: plan.steps.map(step => ({
      id: step.id,
      title: step.title,
      detail: step.detail,
      kind: step.kind,
      ...(step.skillId !== undefined ? { skillId: step.skillId } : {}),
      selected: step.selected,
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonical), "utf8").digest("hex");
}

export function planSigningConfigured(): boolean {
  try {
    proposalSigningKey();
    return true;
  } catch {
    return false;
  }
}

function signature(encoded: string): string {
  return createHmac("sha256", proposalSigningKey()).update(DOMAIN).update(encoded).digest("base64url");
}

export function signPlanToken(input: SignPlanTokenInput, now = Date.now()): { token: string; expiresAt: string; payload: PlanTokenPayload } | null {
  if (!planSigningConfigured()) return null;
  if (!input.creatorId || input.creatorId.length > MAX_ID_FIELD) return null;
  if (!input.workspaceId || input.workspaceId.length > MAX_ID_FIELD) return null;
  if (!input.threadId || input.threadId.length > MAX_ID_FIELD) return null;
  if (!input.conversationId || input.conversationId.length > MAX_ID_FIELD) return null;
  if (!input.requestId || input.requestId.length > MAX_ID_FIELD) return null;
  if (!input.executionRequestId || input.executionRequestId.length > MAX_ID_FIELD) return null;
  if (!input.contextVersion || input.contextVersion.length > MAX_CONTEXT_VERSION) return null;
  if (input.locale !== "en" && input.locale !== "zh-HK") return null;
  if (!input.plan.intent || !input.plan.steps.length) return null;
  const ttl = Math.min(Math.max(Math.floor(input.ttlMs ?? PLAN_TOKEN_TTL_MS), 1_000), PLAN_TOKEN_TTL_MS);
  const exp = now + ttl;
  const payload: PlanTokenPayload = {
    v: VERSION,
    kind: KIND,
    creatorId: input.creatorId,
    workspaceId: input.workspaceId,
    threadId: input.threadId,
    conversationId: input.conversationId,
    requestId: input.requestId,
    executionRequestId: input.executionRequestId,
    contextVersion: input.contextVersion,
    messageHash: planMessageHash(input.message),
    locale: input.locale,
    planHash: planContentHash(input.plan),
    iat: now,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return { token: `${encoded}.${signature(encoded)}`, expiresAt: new Date(exp).toISOString(), payload };
}

function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function hashString(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

/** Verifies signature, domain, version, shape and expiry. Returns null for any invalid or tampered token. */
export function verifyPlanToken(token: string, now = Date.now()): PlanTokenPayload | null {
  if (!planSigningConfigured() || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, provided] = parts;
  if (!encoded || !provided) return null;
  const expected = signature(encoded);
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: Partial<PlanTokenPayload>;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<PlanTokenPayload>;
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  if (payload.v !== VERSION || payload.kind !== KIND) return null;
  if (!boundedString(payload.creatorId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.workspaceId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.threadId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.conversationId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.requestId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.executionRequestId, MAX_ID_FIELD)) return null;
  if (!boundedString(payload.contextVersion, MAX_CONTEXT_VERSION)) return null;
  if (!hashString(payload.messageHash) || !hashString(payload.planHash)) return null;
  if (payload.locale !== "en" && payload.locale !== "zh-HK") return null;
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat) || !Number.isInteger(payload.iat)) return null;
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || !Number.isInteger(payload.exp)) return null;
  if (payload.exp <= now || payload.exp <= payload.iat) return null;
  if (payload.exp - payload.iat > PLAN_TOKEN_TTL_MS) return null;
  return payload as PlanTokenPayload;
}