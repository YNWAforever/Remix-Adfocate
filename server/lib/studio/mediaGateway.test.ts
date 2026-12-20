// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MediaGatewayError, MediaJobGateway, MediaJobProviderError, type MediaJobProvider, type MediaJobScope, type MediaProviderSnapshot } from "./mediaGateway";

const scope: MediaJobScope = { creatorId: "creator-a", workspaceId: "workspace-a" };
const brief = (overrides: Record<string, unknown> = {}) => ({
  action: "generate_image", prompt: "Warm pour-over coffee scene with the confirmed product label.", locale: "en-HK", aspectRatio: "4:5",
  references: [{ id: "coffee-photo-1", kind: "image", role: "reference", privateStorageRef: "private://workspace-a/coffee-photo-1.png", rights: "creator_owned", rightsReference: "creator-upload:coffee-photo-1" }],
  confirmedGuidance: { brand: "Only the confirmed label text.", campaign: null, style: "Warm natural light." },
  disclosures: ["paid_partnership"], idempotencyKey: "coffee-launch-001", maxCredits: 120, ...overrides,
});
const queued: MediaProviderSnapshot = { state: "queued", providerJobRef: "provider-job-1", usageCredits: 0, asset: null };
const asset = (overrides: Record<string, unknown> = {}) => ({
  assetId: "asset-1", kind: "image", privateStorageRef: "private://workspace-a/generated/asset-1.webp", checksumSha256: "A".repeat(64), mimeType: "image/webp",
  byteSize: 245_000, width: 1024, height: 1280, durationSeconds: null, model: "muse-image-v1", providerJobRef: "provider-job-1", ...overrides,
});
const succeeded: MediaProviderSnapshot = { state: "succeeded", providerJobRef: "provider-job-1", usageCredits: 76, asset: asset() };
function setup(overrides: Partial<MediaJobProvider> = {}) {
  let clock = Date.parse("2026-12-20T13:00:00.000Z");
  let sequence = 0;
  const provider: MediaJobProvider = {
    name: "mock-muse", quote: vi.fn(async () => ({ credits: 80 })), submit: vi.fn(async () => queued),
    get: vi.fn(async () => succeeded), cancel: vi.fn(async () => ({ state: "cancelled" as const, providerJobRef: "provider-job-1", usageCredits: 0, asset: null })), ...overrides,
  };
  const gateway = new MediaJobGateway({ provider, now: () => new Date(clock += 1000), newId: () => `id-${++sequence}` });
  return { gateway, provider, advance: (milliseconds: number) => { clock += milliseconds; } };
}
async function prepared(gateway: MediaJobGateway, value: unknown = brief(), target: MediaJobScope = scope) {
  return (await gateway.prepare(target, value)).confirmationId;
}
async function rejectsWith(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy((error: unknown) => error instanceof MediaGatewayError && error.code === code);
}

describe("guarded media job gateway", () => {
  it("requires a fresh scoped confirmation before any provider quote or submission", async () => {
    const { gateway, provider, advance } = setup();
    const preparedJob = await gateway.prepare(scope, brief());
    expect(preparedJob).toMatchObject({ brief: { action: "generate_image", disclosures: ["ai_generated", "paid_partnership"] } });
    expect(provider.quote).not.toHaveBeenCalled();
    expect(provider.submit).not.toHaveBeenCalled();
    await rejectsWith(gateway.confirm({ creatorId: "creator-b", workspaceId: "workspace-a" }, preparedJob.confirmationId), "confirmation_invalid");
    const queuedView = await gateway.confirm(scope, preparedJob.confirmationId);
    expect(provider.quote).toHaveBeenCalledTimes(1);
    expect(provider.submit).toHaveBeenCalledWith({ brief: preparedJob.brief, idempotencyToken: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(queuedView).toMatchObject({ id: "media_job_id-2", state: "queued", quotedCredits: 80, usageCredits: 0, asset: null, review: null });
    expect(queuedView).not.toHaveProperty("providerJobRef");
    expect(queuedView).not.toHaveProperty("fingerprint");
    await rejectsWith(gateway.confirm(scope, preparedJob.confirmationId), "confirmation_invalid");
    const expired = await gateway.prepare(scope, brief({ idempotencyKey: "coffee-launch-expired" }));
    advance(11 * 60 * 1000);
    await rejectsWith(gateway.confirm(scope, expired.confirmationId), "confirmation_expired");
    expect(provider.quote).toHaveBeenCalledTimes(1);
    expect(provider.submit).toHaveBeenCalledTimes(1);
  });

  it("rejects unapproved cost and malformed quotes before reserving a job or calling submit", async () => {
    const expensive = setup({ quote: vi.fn(async () => ({ credits: 121 })) });
    await rejectsWith(expensive.gateway.confirm(scope, await prepared(expensive.gateway)), "cost_ceiling_exceeded");
    expect(expensive.provider.submit).not.toHaveBeenCalled();
    const malformed = setup({ quote: vi.fn(async () => ({ credits: 12.5 })) });
    await rejectsWith(malformed.gateway.confirm(scope, await prepared(malformed.gateway)), "provider_quote_invalid");
    expect(malformed.provider.submit).not.toHaveBeenCalled();
  });

  it("reuses one idempotency key for concurrent identical confirmations and rejects a changed brief", async () => {
    const { gateway, provider } = setup();
    const first = await prepared(gateway);
    const second = await prepared(gateway);
    const [left, right] = await Promise.all([gateway.confirm(scope, first), gateway.confirm(scope, second)]);
    expect(left.id).toBe(right.id);
    expect(provider.submit).toHaveBeenCalledTimes(1);
    const edited = await prepared(gateway, brief({ prompt: "Use a different opening shot." }));
    await rejectsWith(gateway.confirm(scope, edited), "idempotency_conflict");
    expect(provider.submit).toHaveBeenCalledTimes(1);
  });

  it("reconciles running to succeeded once and exposes only bounded private asset metadata", async () => {
    const get = vi.fn().mockResolvedValueOnce({ state: "running", providerJobRef: "provider-job-1", usageCredits: 0, asset: null }).mockResolvedValueOnce(succeeded);
    const { gateway, provider } = setup({ get });
    const queuedView = await gateway.confirm(scope, await prepared(gateway));
    expect(await gateway.refresh(scope, queuedView.id)).toMatchObject({ state: "running", asset: null });
    const completed = await gateway.refresh(scope, queuedView.id);
    expect(completed).toMatchObject({
      state: "succeeded", quotedCredits: 80, usageCredits: 76, lastErrorCode: null,
      asset: { assetId: "asset-1", kind: "image", privateStorageRef: "private://workspace-a/generated/asset-1.webp", checksumSha256: "a".repeat(64), mimeType: "image/webp", byteSize: 245_000, width: 1024, height: 1280, durationSeconds: null, model: "muse-image-v1", providerJobRef: "provider-job-1", provenance: "ai_generated" },
    });
    expect(await gateway.refresh(scope, queuedView.id)).toMatchObject({ state: "succeeded", asset: { assetId: "asset-1" } });
    expect(get).toHaveBeenCalledTimes(2);
    expect(Object.getOwnPropertyNames(MediaJobGateway.prototype).filter(name => /publish|share|submit\(/i.test(name))).toEqual([]);
  });

  it("keeps the brief on definitive failure and treats an ambiguous submission as unknown without billing twice", async () => {
    const failed = setup({ submit: vi.fn(async () => { throw new MediaJobProviderError("definitive"); }) });
    const failedView = await failed.gateway.confirm(scope, await prepared(failed.gateway));
    expect(failedView).toMatchObject({ state: "failed", usageCredits: 0, asset: null, lastErrorCode: "provider_failed", brief: { prompt: brief().prompt, confirmedGuidance: { brand: "Only the confirmed label text." } } });
    expect(await failed.gateway.confirm(scope, await prepared(failed.gateway))).toMatchObject({ id: failedView.id, state: "failed" });
    expect(failed.provider.submit).toHaveBeenCalledTimes(1);

    const ambiguous = setup({ submit: vi.fn(async () => { throw new MediaJobProviderError("unknown"); }) });
    const unknownView = await ambiguous.gateway.confirm(scope, await prepared(ambiguous.gateway));
    expect(unknownView).toMatchObject({ state: "unknown", usageCredits: 0, asset: null, lastErrorCode: "provider_outcome_unknown" });
    expect(await ambiguous.gateway.confirm(scope, await prepared(ambiguous.gateway))).toMatchObject({ id: unknownView.id, state: "unknown" });
    expect(ambiguous.provider.submit).toHaveBeenCalledTimes(1);
    expect(ambiguous.provider.get).not.toHaveBeenCalled();
  });

  it("reconciles an unknown outcome with a provider reference and recovers the original job", async () => {
    const get = vi.fn().mockRejectedValueOnce(new MediaJobProviderError("unknown")).mockResolvedValueOnce(succeeded);
    const { gateway, provider } = setup({ get });
    const view = await gateway.confirm(scope, await prepared(gateway));
    expect(await gateway.refresh(scope, view.id)).toMatchObject({ state: "unknown", lastErrorCode: "provider_outcome_unknown", asset: null });
    const recovered = await gateway.confirm(scope, await prepared(gateway));
    expect(recovered).toMatchObject({ id: view.id, state: "succeeded", asset: { assetId: "asset-1" }, usageCredits: 76 });
    expect(provider.submit).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("turns malformed or public provider success data into unknown without exposing an asset", async () => {
    const get = vi.fn(async () => ({ state: "succeeded" as const, providerJobRef: "provider-job-1", usageCredits: 76, asset: asset({ privateStorageRef: "https://provider.example/public.webp" }) }));
    const { gateway } = setup({ get });
    const view = await gateway.confirm(scope, await prepared(gateway));
    expect(await gateway.refresh(scope, view.id)).toMatchObject({ state: "unknown", asset: null, lastErrorCode: "provider_outcome_unknown" });
    expect(await gateway.getJob(scope, view.id)).toMatchObject({ brief: { prompt: brief().prompt } });
  });

  it("cancels explicitly, keeps terminal results stable and records uncertain cancellation", async () => {
    const { gateway, provider } = setup();
    const view = await gateway.confirm(scope, await prepared(gateway));
    expect(await gateway.cancel(scope, view.id)).toMatchObject({ state: "cancelled", asset: null, lastErrorCode: null });
    expect(await gateway.cancel(scope, view.id)).toMatchObject({ state: "cancelled" });
    expect(provider.cancel).toHaveBeenCalledTimes(1);

    const uncertain = setup({ cancel: vi.fn(async () => { throw new MediaJobProviderError("unknown"); }) });
    const uncertainView = await uncertain.gateway.confirm(scope, await prepared(uncertain.gateway));
    expect(await uncertain.gateway.cancel(scope, uncertainView.id)).toMatchObject({ state: "unknown", lastErrorCode: "provider_outcome_unknown" });

    const completed = setup();
    const completedView = await completed.gateway.confirm(scope, await prepared(completed.gateway));
    await completed.gateway.refresh(scope, completedView.id);
    expect(await completed.gateway.cancel(scope, completedView.id)).toMatchObject({ state: "succeeded", asset: { assetId: "asset-1" } });
    expect(completed.provider.cancel).not.toHaveBeenCalled();
  });

  it("keeps jobs workspace-scoped and requires an explicit private review decision after success", async () => {
    const { gateway } = setup();
    const view = await gateway.confirm(scope, await prepared(gateway));
    const elsewhere = { creatorId: "creator-a", workspaceId: "workspace-b" };
    await rejectsWith(gateway.getJob(elsewhere, view.id), "job_not_found");
    await rejectsWith(gateway.review(scope, view.id, "accepted"), "review_not_available");
    await gateway.refresh(scope, view.id);
    const accepted = await gateway.review(scope, view.id, "accepted");
    expect(accepted.review).toMatchObject({ decision: "accepted" });
    expect(await gateway.review(scope, view.id, "accepted")).toEqual(accepted);
    await rejectsWith(gateway.review(scope, view.id, "discarded"), "review_conflict");
    expect(await gateway.getJob(elsewhere, view.id).catch(error => error.code)).toBe("job_not_found");
  });
});