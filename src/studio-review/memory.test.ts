import { describe, expect, it } from "vitest";
import type { StudioMemory } from "@/lib/studio/memory";
import { createReviewMemoryClient } from "./memory";

describe("review memory fixture client", () => {
  it("seeds active and paused personal memories and isolates named brands", async () => {
    const client = createReviewMemoryClient();
    const personal = await client.list(null);
    expect(personal.memories).toHaveLength(4);
    expect(personal.memories.filter(memory => memory.status === "active")).toHaveLength(3);
    expect(personal.memories.find(memory => memory.status === "paused")).toMatchObject({
      category: "audience",
      sourceKind: "migrated",
    });
    expect(await client.list("cafe")).toEqual({ memories: [] });
  });

  it("creates idempotently, rejects duplicates and requires current revisions", async () => {
    const client = createReviewMemoryClient([]);
    const input = {
      requestId: "request-one",
      brandId: null,
      text: "  Use friendly Cantonese captions  ",
      category: "voice" as const,
    };
    const created = await client.create(input);
    expect(created).toMatchObject({
      brandId: null,
      text: "Use friendly Cantonese captions",
      category: "voice",
      status: "active",
      sourceKind: "manual",
      revision: 1,
    });
    expect(await client.create(input)).toEqual(created);
    await expect(client.create({ ...input, requestId: "request-two" }))
      .rejects.toMatchObject({ code: "DUPLICATE_MEMORY" });

    await expect(client.update(created.id, {
      expectedRevision: 0,
      text: "Updated",
      category: "boundary",
    })).rejects.toMatchObject({ code: "STALE_MEMORY" });
    const updated = await client.update(created.id, {
      expectedRevision: 1,
      text: "Never hide paid partnerships",
      category: "boundary",
    });
    expect(updated).toMatchObject({ text: "Never hide paid partnerships", category: "boundary", revision: 2 });

    const paused = await client.setStatus(created.id, { expectedRevision: 2, status: "paused" });
    expect(paused).toMatchObject({ status: "paused", revision: 3 });
    expect(await client.remove(created.id)).toEqual({ id: created.id, removed: true });
    expect(await client.remove(created.id)).toEqual({ id: created.id, removed: true });
    expect(await client.list(null)).toEqual({ memories: [] });
  });

  it("enforces the 20-memory cap separately for each brand", async () => {
    const seeded: StudioMemory[] = Array.from({ length: 20 }, (_, index) => ({
      id: `memory-${index}`,
      brandId: null,
      text: `Preference ${index}`,
      category: "preference",
      status: "active",
      sourceKind: "manual",
      sourceThreadId: null,
      sourceMessageId: null,
      createdAt: `2026-12-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
      updatedAt: `2026-12-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
      revision: 1,
    }));
    const client = createReviewMemoryClient(seeded);
    await expect(client.create({
      requestId: "over-limit",
      brandId: null,
      text: "A twenty-first personal memory",
      category: "preference",
    })).rejects.toMatchObject({ code: "MEMORY_LIMIT" });
    expect(await client.create({
      requestId: "named-brand",
      brandId: "cafe",
      text: "A separate brand memory",
      category: "preference",
    })).toMatchObject({ brandId: "cafe" });
  });
});
