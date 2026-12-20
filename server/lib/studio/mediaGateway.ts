import { createHash, randomUUID } from "node:crypto";
import { normalizeMediaBrief, type MediaAction, type MediaBrief } from "../../../src/lib/studio/mediaBrief.js";

export type MediaJobScope = Readonly<{ creatorId: string; workspaceId: string }>;
export type MediaJobState = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "unknown";
export type MediaReviewDecision = "accepted" | "edit_again" | "discarded";
export type GeneratedMediaAsset = Readonly<{
  assetId: string;
  kind: "image" | "video";
  privateStorageRef: string;
  checksumSha256: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  durationSeconds: number | null;
  model: string;
  providerJobRef: string;
  provenance: "ai_generated";
  createdAt: string;
}>;
export type MediaJobReview = Readonly<{ decision: MediaReviewDecision; reviewedAt: string }>;
export type MediaJobRecord = Readonly<{
  id: string;
  scope: MediaJobScope;
  brief: MediaBrief;
  fingerprint: string;
  state: MediaJobState;
  providerName: string;
  providerJobRef: string | null;
  quotedCredits: number;
  usageCredits: number;
  asset: GeneratedMediaAsset | null;
  review: MediaJobReview | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
  lastErrorCode: string | null;
}>;
export type MediaJobView = Readonly<{
  id: string;
  state: MediaJobState;
  brief: MediaBrief;
  quotedCredits: number;
  usageCredits: number;
  asset: GeneratedMediaAsset | null;
  review: MediaJobReview | null;
  createdAt: string;
  updatedAt: string;
  lastErrorCode: string | null;
}>;
export type MediaProviderSnapshot = Readonly<{
  state: MediaJobState;
  providerJobRef: string | null;
  usageCredits: number;
  asset: unknown;
}>;
export interface MediaJobProvider {
  readonly name: string;
  quote(brief: MediaBrief): Promise<Readonly<{ credits: number }>>;
  submit(input: Readonly<{ brief: MediaBrief; idempotencyToken: string }>): Promise<MediaProviderSnapshot>;
  get(providerJobRef: string): Promise<MediaProviderSnapshot>;
  cancel(providerJobRef: string): Promise<MediaProviderSnapshot>;
}
export class MediaJobProviderError extends Error {
  constructor(readonly outcome: "definitive" | "unknown") { super(outcome === "unknown" ? "media_provider_outcome_unknown" : "media_provider_failed"); this.name = "MediaJobProviderError"; }
}
export interface MediaJobStore {
  lookupByKey(scope: MediaJobScope, idempotencyKey: string): Promise<MediaJobRecord | null>;
  reserve(record: MediaJobRecord): Promise<Readonly<{ record: MediaJobRecord; created: boolean }>>;
  get(scope: MediaJobScope, id: string): Promise<MediaJobRecord | null>;
  save(record: MediaJobRecord, expectedRevision: number): Promise<MediaJobRecord>;
}
export class MediaJobStoreConflictError extends Error {
  constructor() { super("media_job_revision_conflict"); this.name = "MediaJobStoreConflictError"; }
}
export class InMemoryMediaJobStore implements MediaJobStore {
  private readonly jobs = new Map<string, MediaJobRecord>();
  private readonly keys = new Map<string, string>();
  private key(scope: MediaJobScope, idempotencyKey: string) { return `${scope.creatorId}\u0000${scope.workspaceId}\u0000${idempotencyKey}`; }
  async lookupByKey(scope: MediaJobScope, idempotencyKey: string) {
    const id = this.keys.get(this.key(scope, idempotencyKey));
    return id ? this.jobs.get(id) ?? null : null;
  }
  async reserve(record: MediaJobRecord) {
    const key = this.key(record.scope, record.brief.idempotencyKey);
    const existingId = this.keys.get(key);
    if (existingId) return { record: this.jobs.get(existingId)!, created: false };
    if (this.jobs.has(record.id)) throw new MediaJobStoreConflictError();
    this.jobs.set(record.id, record);
    this.keys.set(key, record.id);
    return { record, created: true };
  }
  async get(scope: MediaJobScope, id: string) {
    const record = this.jobs.get(id);
    return record && record.scope.creatorId === scope.creatorId && record.scope.workspaceId === scope.workspaceId ? record : null;
  }
  async save(record: MediaJobRecord, expectedRevision: number) {
    const current = await this.get(record.scope, record.id);
    if (!current || current.revision !== expectedRevision) throw new MediaJobStoreConflictError();
    const saved: MediaJobRecord = { ...record, revision: current.revision + 1 };
    this.jobs.set(saved.id, saved);
    return saved;
  }
}

export type MediaGatewayErrorCode = "invalid_scope" | "invalid_brief" | "invalid_action" | "invalid_prompt" | "invalid_locale" | "invalid_aspect_ratio" | "invalid_duration" | "invalid_references" | "invalid_guidance" | "invalid_disclosures" | "invalid_idempotency_key" | "invalid_credit_ceiling" | "confirmation_invalid" | "confirmation_expired" | "idempotency_conflict" | "cost_ceiling_exceeded" | "provider_quote_invalid" | "job_not_found" | "review_not_available" | "review_conflict";
export class MediaGatewayError extends Error {
  constructor(readonly code: MediaGatewayErrorCode) { super(code); this.name = "MediaGatewayError"; }
}

type PendingConfirmation = Readonly<{ scope: MediaJobScope; brief: MediaBrief; fingerprint: string; expiresAt: number }>;
type NormalizedSnapshot = Readonly<{ state: MediaJobState; providerJobRef: string | null; usageCredits: number; asset: GeneratedMediaAsset | null }>;
type GatewayDependencies = Readonly<{ provider: MediaJobProvider; store?: MediaJobStore; now?: () => Date; newId?: () => string; confirmationTtlMs?: number }>;
type Row = Record<string, unknown>;
const STATES: readonly MediaJobState[] = ["queued", "running", "succeeded", "failed", "cancelled", "unknown"];
const DECISIONS: readonly MediaReviewDecision[] = ["accepted", "edit_again", "discarded"];
const PROVIDER_REF = /^[A-Za-z0-9_.:/-]{1,200}$/;
const ASSET_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PRIVATE_STORAGE = /^private:\/\/[a-z0-9][a-z0-9/_.-]{2,180}$/;
const MODEL = /^[A-Za-z0-9_.:/-]{1,100}$/;
const CHECKSUM = /^[a-f0-9]{64}$/;
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const TERMINAL = new Set<MediaJobState>(["succeeded", "failed", "cancelled"]);

function row(value: unknown): Row | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : null; }
function integer(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum ? value : null;
}
function fingerprintFor(scope: MediaJobScope, brief: MediaBrief): string {
  return createHash("sha256").update(scope.creatorId + "\u0000" + scope.workspaceId + "\u0000" + JSON.stringify(brief)).digest("hex");
}
function expectedAssetKind(action: MediaAction): "image" | "video" { return action === "generate_image" ? "image" : "video"; }
function normalizeAsset(value: unknown, record: MediaJobRecord, providerJobRef: string, createdAt: string): GeneratedMediaAsset {
  const asset = row(value);
  if (!asset) throw new Error("invalid_asset");
  const kind = expectedAssetKind(record.brief.action);
  const expectedMimes = kind === "image" ? IMAGE_MIME : VIDEO_MIME;
  if (asset.kind !== kind || typeof asset.mimeType !== "string" || !expectedMimes.has(asset.mimeType)) throw new Error("invalid_asset");
  if (typeof asset.assetId !== "string" || !ASSET_ID.test(asset.assetId) || typeof asset.privateStorageRef !== "string" || !PRIVATE_STORAGE.test(asset.privateStorageRef)) throw new Error("invalid_asset");
  if (typeof asset.checksumSha256 !== "string" || !CHECKSUM.test(asset.checksumSha256.toLowerCase()) || typeof asset.model !== "string" || !MODEL.test(asset.model)) throw new Error("invalid_asset");
  if (asset.providerJobRef !== providerJobRef) throw new Error("invalid_asset");
  const byteSize = integer(asset.byteSize, 1, 5_000_000_000);
  const width = integer(asset.width, 1, 16_384);
  const height = integer(asset.height, 1, 16_384);
  if (byteSize === null || width === null || height === null) throw new Error("invalid_asset");
  let durationSeconds: number | null = null;
  if (kind === "image") {
    if (asset.durationSeconds !== undefined && asset.durationSeconds !== null) throw new Error("invalid_asset");
  } else {
    durationSeconds = integer(asset.durationSeconds, 1, 600);
    if (durationSeconds === null) throw new Error("invalid_asset");
  }
  return {
    assetId: asset.assetId, kind, privateStorageRef: asset.privateStorageRef, checksumSha256: asset.checksumSha256.toLowerCase(), mimeType: asset.mimeType,
    byteSize, width, height, durationSeconds, model: asset.model, providerJobRef, provenance: "ai_generated", createdAt,
  };
}
function normalizeSnapshot(value: unknown, record: MediaJobRecord, nowIso: string): NormalizedSnapshot {
  const snapshot = row(value);
  if (!snapshot || typeof snapshot.state !== "string" || !STATES.includes(snapshot.state as MediaJobState)) throw new Error("invalid_snapshot");
  const state = snapshot.state as MediaJobState;
  const ref = snapshot.providerJobRef;
  if (ref !== null && (typeof ref !== "string" || !PROVIDER_REF.test(ref))) throw new Error("invalid_snapshot");
  if (state !== "unknown" && typeof ref !== "string") throw new Error("invalid_snapshot");
  const usageCredits = integer(snapshot.usageCredits, 0, record.brief.maxCredits);
  if (usageCredits === null) throw new Error("invalid_snapshot");
  if (state !== "succeeded") {
    if (snapshot.asset !== undefined && snapshot.asset !== null) throw new Error("invalid_snapshot");
    return { state, providerJobRef: ref, usageCredits, asset: null };
  }
  if (typeof ref !== "string") throw new Error("invalid_snapshot");
  return { state, providerJobRef: ref, usageCredits, asset: normalizeAsset(snapshot.asset, record, ref, nowIso) };
}

/** Server-side coordinator. It has no publisher, public-share or chat-bytes methods. */
export class MediaJobGateway {
  private readonly provider: MediaJobProvider;
  private readonly store: MediaJobStore;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly ttlMs: number;
  private readonly pending = new Map<string, PendingConfirmation>();

  constructor(dependencies: GatewayDependencies) {
    this.provider = dependencies.provider;
    this.store = dependencies.store ?? new InMemoryMediaJobStore();
    this.now = dependencies.now ?? (() => new Date());
    this.newId = dependencies.newId ?? randomUUID;
    this.ttlMs = dependencies.confirmationTtlMs ?? 10 * 60 * 1000;
  }
  private nowMs(): number { const value = this.now().getTime(); if (!Number.isFinite(value)) throw new Error("invalid_clock"); return value; }
  private scope(value: MediaJobScope): MediaJobScope {
    const creatorId = typeof value?.creatorId === "string" ? value.creatorId.trim() : "";
    const workspaceId = typeof value?.workspaceId === "string" ? value.workspaceId.trim() : "";
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(creatorId) || !/^[A-Za-z0-9_.:-]{1,128}$/.test(workspaceId)) throw new MediaGatewayError("invalid_scope");
    return { creatorId, workspaceId };
  }
  private view(record: MediaJobRecord): MediaJobView {
    return { id: record.id, state: record.state, brief: record.brief, quotedCredits: record.quotedCredits, usageCredits: record.usageCredits, asset: record.asset, review: record.review, createdAt: record.createdAt, updatedAt: record.updatedAt, lastErrorCode: record.lastErrorCode };
  }
  private async persist(next: MediaJobRecord): Promise<MediaJobRecord> {
    try { return await this.store.save(next, next.revision); }
    catch (error) {
      if (!(error instanceof MediaJobStoreConflictError)) throw error;
      return await this.store.get(next.scope, next.id) ?? next;
    }
  }
  private prune(now: number): void {
    for (const [id, pending] of this.pending) if (pending.expiresAt < now) this.pending.delete(id);
    if (this.pending.size < 500) return;
    for (const id of this.pending.keys()) { this.pending.delete(id); if (this.pending.size < 500) break; }
  }

  async prepare(scopeInput: MediaJobScope, input: unknown): Promise<Readonly<{ confirmationId: string; brief: MediaBrief; expiresAt: string }>> {
    const scope = this.scope(scopeInput);
    const parsed = normalizeMediaBrief(input);
    if (!parsed.ok) throw new MediaGatewayError(parsed.code);
    const now = this.nowMs();
    this.prune(now);
    const confirmationId = "media_confirm_" + this.newId();
    const expiresAt = now + this.ttlMs;
    this.pending.set(confirmationId, { scope, brief: parsed.brief, fingerprint: fingerprintFor(scope, parsed.brief), expiresAt });
    return { confirmationId, brief: parsed.brief, expiresAt: new Date(expiresAt).toISOString() };
  }

  async confirm(scopeInput: MediaJobScope, confirmationId: string): Promise<MediaJobView> {
    const scope = this.scope(scopeInput);
    const pending = this.pending.get(confirmationId);
    if (!pending || pending.scope.creatorId !== scope.creatorId || pending.scope.workspaceId !== scope.workspaceId) throw new MediaGatewayError("confirmation_invalid");
    this.pending.delete(confirmationId);
    const now = this.nowMs();
    if (pending.expiresAt < now) throw new MediaGatewayError("confirmation_expired");
    const existing = await this.store.lookupByKey(scope, pending.brief.idempotencyKey);
    if (existing) return this.resolveExisting(existing, pending.fingerprint);
    let quotedCredits: number;
    try {
      const quote = row(await this.provider.quote(pending.brief));
      const credits = integer(quote?.credits, 0, 1_000_000);
      if (credits === null) throw new MediaGatewayError("provider_quote_invalid");
      if (credits > pending.brief.maxCredits) throw new MediaGatewayError("cost_ceiling_exceeded");
      quotedCredits = credits;
    } catch (error) {
      if (error instanceof MediaGatewayError) throw error;
      throw new MediaGatewayError("provider_quote_invalid");
    }
    const nowIso = new Date(now).toISOString();
    const record: MediaJobRecord = {
      id: "media_job_" + this.newId(), scope, brief: pending.brief, fingerprint: pending.fingerprint, state: "queued", providerName: this.provider.name,
      providerJobRef: null, quotedCredits, usageCredits: 0, asset: null, review: null, createdAt: nowIso, updatedAt: nowIso, revision: 0, lastErrorCode: null,
    };
    const reserved = await this.store.reserve(record);
    if (!reserved.created) return this.resolveExisting(reserved.record, pending.fingerprint);
    return this.dispatch(reserved.record);
  }

  private async resolveExisting(record: MediaJobRecord, fingerprint: string): Promise<MediaJobView> {
    if (record.fingerprint !== fingerprint) throw new MediaGatewayError("idempotency_conflict");
    if (record.state === "unknown" && record.providerJobRef) return this.refresh(record.scope, record.id);
    return this.view(record);
  }

  private async dispatch(record: MediaJobRecord): Promise<MediaJobView> {
    const nowIso = new Date(this.nowMs()).toISOString();
    try {
      const snapshot = normalizeSnapshot(await this.provider.submit({ brief: record.brief, idempotencyToken: record.fingerprint }), record, nowIso);
      const lastErrorCode = snapshot.state === "failed" ? "provider_failed" : snapshot.state === "unknown" ? "provider_outcome_unknown" : null;
      const saved = await this.persist({ ...record, state: snapshot.state, providerJobRef: snapshot.providerJobRef, usageCredits: snapshot.usageCredits, asset: snapshot.asset, updatedAt: nowIso, lastErrorCode });
      return this.view(saved);
    } catch (error) {
      const definitive = error instanceof MediaJobProviderError && error.outcome === "definitive";
      const saved = await this.persist({ ...record, state: definitive ? "failed" : "unknown", updatedAt: nowIso, lastErrorCode: definitive ? "provider_failed" : "provider_outcome_unknown" });
      return this.view(saved);
    }
  }

  async getJob(scopeInput: MediaJobScope, jobId: string): Promise<MediaJobView> {
    const scope = this.scope(scopeInput);
    const record = await this.store.get(scope, jobId);
    if (!record) throw new MediaGatewayError("job_not_found");
    return this.view(record);
  }

  async refresh(scopeInput: MediaJobScope, jobId: string): Promise<MediaJobView> {
    const scope = this.scope(scopeInput);
    const record = await this.store.get(scope, jobId);
    if (!record) throw new MediaGatewayError("job_not_found");
    if (TERMINAL.has(record.state) || !record.providerJobRef) return this.view(record);
    const nowIso = new Date(this.nowMs()).toISOString();
    try {
      const snapshot = normalizeSnapshot(await this.provider.get(record.providerJobRef), record, nowIso);
      const lastErrorCode = snapshot.state === "failed" ? "provider_failed" : snapshot.state === "unknown" ? "provider_outcome_unknown" : null;
      const saved = await this.persist({ ...record, state: snapshot.state, providerJobRef: snapshot.providerJobRef, usageCredits: snapshot.usageCredits, asset: snapshot.asset, updatedAt: nowIso, lastErrorCode });
      return this.view(saved);
    } catch {
      const saved = await this.persist({ ...record, state: "unknown", updatedAt: nowIso, lastErrorCode: "provider_outcome_unknown" });
      return this.view(saved);
    }
  }

  async cancel(scopeInput: MediaJobScope, jobId: string): Promise<MediaJobView> {
    const scope = this.scope(scopeInput);
    const record = await this.store.get(scope, jobId);
    if (!record) throw new MediaGatewayError("job_not_found");
    if (TERMINAL.has(record.state) || !record.providerJobRef) return this.view(record);
    const nowIso = new Date(this.nowMs()).toISOString();
    try {
      const snapshot = normalizeSnapshot(await this.provider.cancel(record.providerJobRef), record, nowIso);
      const lastErrorCode = snapshot.state === "failed" ? "provider_failed" : snapshot.state === "unknown" ? "provider_outcome_unknown" : null;
      const saved = await this.persist({ ...record, state: snapshot.state, providerJobRef: snapshot.providerJobRef, usageCredits: snapshot.usageCredits, asset: snapshot.asset, updatedAt: nowIso, lastErrorCode });
      return this.view(saved);
    } catch {
      const saved = await this.persist({ ...record, state: "unknown", updatedAt: nowIso, lastErrorCode: "provider_outcome_unknown" });
      return this.view(saved);
    }
  }

  async review(scopeInput: MediaJobScope, jobId: string, decision: MediaReviewDecision): Promise<MediaJobView> {
    const scope = this.scope(scopeInput);
    if (!DECISIONS.includes(decision)) throw new MediaGatewayError("review_not_available");
    const record = await this.store.get(scope, jobId);
    if (!record) throw new MediaGatewayError("job_not_found");
    if (record.state !== "succeeded" || !record.asset) throw new MediaGatewayError("review_not_available");
    if (record.review) {
      if (record.review.decision === decision) return this.view(record);
      throw new MediaGatewayError("review_conflict");
    }
    const saved = await this.persist({ ...record, review: { decision, reviewedAt: new Date(this.nowMs()).toISOString() }, updatedAt: new Date(this.nowMs()).toISOString() });
    return this.view(saved);
  }
}