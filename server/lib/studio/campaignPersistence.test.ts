// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { createCampaignContext } from "../../../src/lib/planning/campaignContext.js";
import {
  readStudioCampaignContext,
  removeStudioCampaignContext,
  saveStudioCampaignContext,
  StudioCampaignPersistenceError,
} from "./campaignPersistence.js";

const actor = { workspaceId: "workspace-1", creatorId: "creator-1" };
const draft = {
  title: "  Weekend brunch ",
  objective: "Bring nearby office workers in",
  audience: "Hong Kong office workers",
  channels: ["Instagram", " instagram ", "Reels"],
  deliverables: ["Caption"],
  keyFacts: ["Opens at 10:00"],
  deadline: "2026-12-20",
};
const row = {
  id: "campaign-brunch",
  brand_id: "brand-1",
  revision: 2,
  title: "Weekend brunch",
  objective: draft.objective,
  audience: draft.audience,
  channels: ["Instagram", "Reels"],
  deliverables: ["Caption"],
  key_facts: ["Opens at 10:00"],
  deadline: "2026-12-20",
  updated_at: "2026-12-17T02:00:00Z",
};

it("reads only the actor and brand row and maps it into the shared campaign contract", async () => {
  const filters: Array<[string, unknown]> = [];
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((key: string, value: unknown) => { filters.push([key, value]); return builder; }),
    maybeSingle: vi.fn(async () => ({ data: row, error: null })),
  };
  const client = { from: vi.fn(() => builder) } as unknown as Pick<SupabaseClient, "from">;
  await expect(readStudioCampaignContext(client, actor, "brand-1")).resolves.toMatchObject({
    scope: "creator-studio",
    id: "campaign-brunch",
    revision: 2,
    title: "Weekend brunch",
    keyFacts: ["Opens at 10:00"],
    contextVersion: expect.stringMatching(/^campaign:creator-studio:/),
  });
  expect(client.from).toHaveBeenCalledWith("studio_campaign_contexts");
  expect(filters).toEqual([
    ["workspace_id", "workspace-1"],
    ["creator_id", "creator-1"],
    ["brand_id", "brand-1"],
  ]);
});

it("normalizes the draft and maps the revision-safe save response", async () => {
  const rpc = vi.fn(async () => ({
    data: {
      id: "campaign-brunch",
      brandId: "brand-1",
      revision: 2,
      title: "Weekend brunch",
      objective: draft.objective,
      audience: draft.audience,
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
      updatedAt: "2026-12-17T02:00:00Z",
    },
    error: null,
  }));
  const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
  const saved = await saveStudioCampaignContext(client, actor, {
    brandId: "brand-1",
    expectedId: row.id,
    expectedRevision: 1,
    requestId: "request-1",
    draft,
  });
  expect(saved).toMatchObject({ revision: 2, title: "Weekend brunch", channels: ["Instagram", "Reels"] });
  expect(rpc).toHaveBeenCalledWith("save_studio_campaign_context", {
    p_workspace: "workspace-1",
    p_creator: "creator-1",
    p_brand: "brand-1",
    p_campaign: row.id,
    p_revision: 1,
    p_request: "request-1",
    p_payload: {
      title: "Weekend brunch",
      objective: draft.objective,
      audience: draft.audience,
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
    },
  });
});

it("fails closed for an unmigrated schema, stale writes, changed retries and invalid input", async () => {
  const unmigrated = {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "PGRST205", message: "missing" } }) }) }) }) }),
    }),
  } as unknown as Pick<SupabaseClient, "from">;
  await expect(readStudioCampaignContext(unmigrated, actor, "brand-1"))
    .rejects.toMatchObject({ code: "CAMPAIGN_CONTEXT_UNAVAILABLE", status: 503 });

  const invalidRpc = vi.fn();
  await expect(saveStudioCampaignContext({ rpc: invalidRpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    brandId: "brand-1", expectedId: null, expectedRevision: 0, requestId: "request-invalid", draft: { ...draft, title: " " },
  })).rejects.toMatchObject({ code: "INVALID_CAMPAIGN_CONTEXT", status: 400 });
  expect(invalidRpc).not.toHaveBeenCalled();

  for (const [message, code, status] of [
    ["STALE_CAMPAIGN_CONTEXT", "STALE_CAMPAIGN_CONTEXT", 409],
    ["CAMPAIGN_REQUEST_MISMATCH", "CAMPAIGN_REQUEST_MISMATCH", 409],
    ["NOT_FOUND", "NOT_FOUND", 404],
  ] as const) {
    const client = {
      rpc: async () => ({ data: null, error: { message } }),
    } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(removeStudioCampaignContext(client, actor, {
      brandId: "brand-1", expectedId: row.id, expectedRevision: 2, requestId: `request-${code}`,
    })).rejects.toEqual(expect.objectContaining({ code, status }));
  }
});

it("removes by brand revision and request id and rejects malformed RPC replies", async () => {
  const rpc = vi.fn(async () => ({ data: { removed: true }, error: null }));
  await expect(removeStudioCampaignContext({ rpc } as unknown as Pick<SupabaseClient, "rpc">, actor, {
    brandId: "brand-1", expectedId: row.id, expectedRevision: 3, requestId: "request-remove",
  })).resolves.toEqual({ removed: true });
  expect(rpc).toHaveBeenCalledWith("remove_studio_campaign_context", {
    p_workspace: "workspace-1",
    p_creator: "creator-1",
    p_brand: "brand-1",
    p_campaign: row.id,
    p_revision: 3,
    p_request: "request-remove",
  });
  const malformed = {
    rpc: async () => ({ data: { removed: false }, error: null }),
  } as unknown as Pick<SupabaseClient, "rpc">;
  await expect(removeStudioCampaignContext(malformed, actor, {
    brandId: "brand-1", expectedId: row.id, expectedRevision: 3, requestId: "request-bad",
  })).rejects.toBeInstanceOf(StudioCampaignPersistenceError);
});

it("keeps the shared context version deterministic for a mapped server row", () => {
  const build = () => createCampaignContext({
    scope: "creator-studio",
    id: row.id,
    revision: row.revision,
    updatedAt: row.updated_at,
    title: row.title,
    objective: row.objective,
    audience: row.audience,
    channels: row.channels,
    deliverables: row.deliverables,
    keyFacts: row.key_facts,
    deadline: row.deadline,
  });
  const first = build();
  expect(first.contextVersion).toBe(build().contextVersion);
  expect(first.contextVersion).toMatch(/^campaign:creator-studio:[0-9a-f]{16}$/);
});

it("maps the personal space to the trusted creator for read, save and remove", async () => {
  const personal = { ...row, brand_id: actor.creatorId, revision: 1 };
  const builder = {
    select: vi.fn(() => builder), eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => ({ data: personal, error: null })),
  };
  const rpc = vi.fn().mockResolvedValueOnce({ data: personal, error: null })
    .mockResolvedValueOnce({ data: { removed: true }, error: null });
  const client = { from: () => builder, rpc } as unknown as Pick<SupabaseClient, "from" | "rpc">;
  expect((await readStudioCampaignContext(client, actor, null))?.id).toBe(personal.id);
  expect(builder.eq).toHaveBeenCalledWith("brand_id", actor.creatorId);
  await saveStudioCampaignContext(client, actor, {
    brandId: null, expectedId: null, expectedRevision: 0, requestId: "create", draft,
  });
  await removeStudioCampaignContext(client, actor, {
    brandId: null, expectedId: personal.id, expectedRevision: 1, requestId: "remove",
  });
  expect(rpc).toHaveBeenCalledWith("save_studio_campaign_context", expect.objectContaining({
    p_brand: actor.creatorId, p_campaign: null, p_revision: 0,
  }));
  expect(rpc).toHaveBeenCalledWith("remove_studio_campaign_context", expect.objectContaining({
    p_brand: actor.creatorId, p_campaign: personal.id, p_revision: 1,
  }));
});

it("rejects mismatched identities and malformed values before using a saved row", async () => {
  const input = { brandId: "brand-1", expectedId: row.id, expectedRevision: 1, requestId: "update", draft };
  for (const patch of [
    { brand_id: "other" }, { id: "replacement" }, { revision: 3 }, { deadline: 123 },
    { channels: [false] }, { key_facts: null }, { title: "" }, { audience: null },
  ]) {
    const client = { rpc: async () => ({ data: { ...row, ...patch }, error: null }) } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(saveStudioCampaignContext(client, actor, input)).rejects.toMatchObject({ status: 503 });
  }
  const rpc = vi.fn();
  for (const patch of [{ expectedId: null }, { expectedRevision: 0 }, { expectedRevision: -1 }, { brandId: "" }]) {
    await expect(saveStudioCampaignContext({ rpc } as unknown as Pick<SupabaseClient, "rpc">, actor, { ...input, ...patch }))
      .rejects.toMatchObject({ status: 400 });
  }
  expect(rpc).not.toHaveBeenCalled();
});
