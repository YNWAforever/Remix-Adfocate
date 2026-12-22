import { describe, expect, it } from "vitest";
import { createReviewCampaignClient } from "./campaignContext";

const draft = {
  title: "Weekend brunch launch",
  objective: "Bring nearby office workers in this weekend",
  audience: "Hong Kong office workers who enjoy coffee",
  channels: ["Instagram", "Reels"],
  deliverables: ["Caption", "30-second reel"],
  keyFacts: ["Opens at 10:00", "Weekend menu only"],
  deadline: "2026-12-20",
};

describe("review campaign context client", () => {
  it("creates, revises and removes one brand-scoped campaign in memory", async () => {
    const client = createReviewCampaignClient();
    expect(await client.read(null)).toEqual({ campaign: null });
    const created = await client.save({
      requestId: "create-1",
      brandId: "island-coffee",
      expectedRevision: 0,
      draft: { ...draft, title: "  Weekend brunch launch  " },
    });
    expect(created).toMatchObject({
      title: "Weekend brunch launch",
      audience: draft.audience,
      channels: draft.channels,
      deliverables: draft.deliverables,
      keyFacts: draft.keyFacts,
      revision: 1,
    });
    expect(created.id).toMatch(/^campaign-/);
    expect((await client.read("island-coffee")).campaign).toEqual(created);
    expect((await client.read(null)).campaign).toBeNull();

    const updated = await client.save({
      requestId: "update-1",
      brandId: "island-coffee",
      expectedId: created.id,
      expectedRevision: created.revision,
      draft: { ...draft, title: "Weekend brunch and tasting" },
    });
    expect(updated.id).toBe(created.id);
    expect(updated.revision).toBe(2);
    expect(updated.contextVersion).not.toBe(created.contextVersion);

    expect(await client.remove({
      requestId: "remove-1",
      brandId: "island-coffee",
      expectedId: updated.id,
      expectedRevision: updated.revision,
    })).toEqual({ removed: true });
    expect((await client.read("island-coffee")).campaign).toBeNull();
  });

  it("replays identical request IDs and rejects changed retries or stale revisions", async () => {
    const client = createReviewCampaignClient();
    const input = { requestId: "idempotent", brandId: null, expectedRevision: 0, draft };
    const first = await client.save(input);
    expect(await client.save(input)).toEqual(first);
    await expect(client.save({ ...input, draft: { ...draft, title: "Changed payload" } }))
      .rejects.toMatchObject({ status: 409, code: "CAMPAIGN_CONTEXT_REQUEST_MISMATCH" });
    await expect(client.save({ ...input, requestId: "stale", expectedRevision: 0 }))
      .rejects.toMatchObject({ status: 409, code: "STALE_CAMPAIGN_CONTEXT" });
  });

  it("rejects invalid required fields without changing the active campaign", async () => {
    const client = createReviewCampaignClient();
    await expect(client.save({
      requestId: "invalid",
      brandId: null,
      expectedRevision: 0,
      draft: { ...draft, title: " " },
    })).rejects.toMatchObject({ status: 400, code: "INVALID_CAMPAIGN_CONTEXT" });
    expect((await client.read(null)).campaign).toBeNull();
  });

  it("binds the last change to the brand and rejects old writes after delete and recreation", async () => {
    const client = createReviewCampaignClient();
    const create = { requestId: "first", brandId: null, expectedRevision: 0, draft };
    const first = await client.save(create);
    const remove = { requestId: "remove", brandId: null, expectedRevision: 1, expectedId: first.id };
    await client.remove(remove);
    expect(client.isLatestChange(null, "remove")).toBe(true);
    expect(client.isLatestChange("cafe", "remove")).toBe(false);
    const second = await client.save({ ...create, requestId: "next" });
    expect(second.id).not.toBe(first.id);
    expect(client.isLatestChange(null, "remove")).toBe(false);
    await expect(client.remove(remove)).rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT" });
    await expect(client.save(create)).rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT" });
    await expect(client.save({ ...remove, draft, requestId: "late-edit" }))
      .rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT" });
    await expect(client.remove({ ...remove, requestId: "late-delete" }))
      .rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT" });
    expect(client.current(null)).toEqual(second);
  });
});
