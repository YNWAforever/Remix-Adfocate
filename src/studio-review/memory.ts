import { ApiError } from "@/lib/api";
import { MAX_MEMORIES, MEMORY_LENGTH } from "@/lib/studio/brand";
import {
  memoryCategories,
  memoryTextKey,
  type MemoryCategory,
  type MemoryHubClient,
  type StudioMemory,
} from "@/lib/studio/memory";

const seedMemories: StudioMemory[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    brandId: null,
    text: "Use short, warm Cantonese sentences in captions.",
    category: "voice",
    status: "active",
    sourceKind: "chat",
    sourceThreadId: "sample-thread",
    sourceMessageId: "sample-message-1",
    createdAt: "2026-12-14T02:20:00Z",
    updatedAt: "2026-12-14T02:20:00Z",
    revision: 1,
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    brandId: null,
    text: "Avoid health claims and always disclose paid partnerships.",
    category: "boundary",
    status: "active",
    sourceKind: "manual",
    sourceThreadId: null,
    sourceMessageId: null,
    createdAt: "2026-12-12T06:00:00Z",
    updatedAt: "2026-12-12T06:00:00Z",
    revision: 1,
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    brandId: null,
    text: "Start creative drafts with a three-shot filming checklist.",
    category: "workflow",
    status: "active",
    sourceKind: "chat",
    sourceThreadId: "sample-thread",
    sourceMessageId: "sample-message-2",
    createdAt: "2026-12-10T08:30:00Z",
    updatedAt: "2026-12-10T08:30:00Z",
    revision: 1,
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    brandId: null,
    text: "Hong Kong office workers who enjoy pour-over coffee.",
    category: "audience",
    status: "paused",
    sourceKind: "migrated",
    sourceThreadId: null,
    sourceMessageId: null,
    createdAt: "2026-12-08T03:15:00Z",
    updatedAt: "2026-12-13T04:00:00Z",
    revision: 2,
  },
];

function invalid(message: string) {
  return new ApiError(400, "INVALID_MEMORY", message);
}

type ReviewMemoryClient = MemoryHubClient & {
  activeTexts(brandId: string | null): string[] | undefined;
};

export function createReviewMemoryClient(initial: StudioMemory[] = structuredClone(seedMemories)): ReviewMemoryClient {
  const memories = new Map(initial.map(memory => [memory.id, memory]));
  const managedBrands = new Set(initial.map(memory => memory.brandId));
  const requests = new Map<string, string>();

  function owned(id: string) {
    const memory = memories.get(id);
    if (!memory) throw new ApiError(404, "MEMORY_NOT_FOUND", "Memory is unavailable");
    return memory;
  }

  function cleanText(text: string) {
    const value = text.trim();
    if (!value || value.length > MEMORY_LENGTH || value.includes("\0")) throw invalid("Memory text is invalid");
    return value;
  }

  function cleanCategory(category: MemoryCategory) {
    if (!memoryCategories.includes(category)) throw invalid("Memory category is invalid");
    return category;
  }

  function duplicate(brandId: string | null, text: string, except?: string) {
    const key = memoryTextKey(text);
    return [...memories.values()].some(memory =>
      memory.id !== except && memory.brandId === brandId && memoryTextKey(memory.text) === key);
  }

  return {
    activeTexts(brandId) {
      // Once a brand has used the Hub, an empty list must stay empty even
      // after all entries are paused or removed.
      if (!managedBrands.has(brandId)) return undefined;
      return [...memories.values()].reverse()
        .filter(memory => memory.brandId === brandId && memory.status === "active")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(memory => memory.text);
    },
    async list(brandId) {
      const rows = [...memories.values()]
        .filter(memory => memory.brandId === brandId)
        .sort((a, b) => Number(a.status === "paused") - Number(b.status === "paused") ||
          b.updatedAt.localeCompare(a.updatedAt));
      return { memories: structuredClone(rows) };
    },
    async create(input) {
      const previous = requests.get(input.requestId);
      if (previous) return structuredClone(owned(previous));
      if ([...memories.values()].filter(memory => memory.brandId === input.brandId).length >= MAX_MEMORIES) {
        throw new ApiError(409, "MEMORY_LIMIT", "Memory limit reached");
      }
      const text = cleanText(input.text);
      const category = cleanCategory(input.category);
      if (duplicate(input.brandId, text)) throw new ApiError(409, "DUPLICATE_MEMORY", "Memory already exists");
      const at = new Date().toISOString();
      const memory: StudioMemory = {
        id: crypto.randomUUID(),
        brandId: input.brandId,
        text,
        category,
        status: "active",
        sourceKind: input.sourceKind ?? "manual",
        sourceThreadId: input.sourceKind === "chat" ? input.sourceThreadId ?? null : null,
        sourceMessageId: input.sourceKind === "chat" ? input.sourceMessageId ?? null : null,
        createdAt: at,
        updatedAt: at,
        revision: 1,
      };
      memories.set(memory.id, memory);
      managedBrands.add(memory.brandId);
      requests.set(input.requestId, memory.id);
      return structuredClone(memory);
    },
    async update(id, input) {
      const memory = owned(id);
      if (memory.revision !== input.expectedRevision) throw new ApiError(409, "STALE_MEMORY", "Memory changed");
      const text = cleanText(input.text);
      const category = cleanCategory(input.category);
      if (duplicate(memory.brandId, text, id)) throw new ApiError(409, "DUPLICATE_MEMORY", "Memory already exists");
      const updated: StudioMemory = {
        ...memory,
        text,
        category,
        updatedAt: new Date().toISOString(),
        revision: memory.revision + 1,
      };
      memories.set(id, updated);
      return structuredClone(updated);
    },
    async setStatus(id, input) {
      const memory = owned(id);
      if (memory.revision !== input.expectedRevision) throw new ApiError(409, "STALE_MEMORY", "Memory changed");
      if (input.status !== "active" && input.status !== "paused") throw invalid("Memory status is invalid");
      const updated: StudioMemory = {
        ...memory,
        status: input.status,
        updatedAt: new Date().toISOString(),
        revision: memory.revision + 1,
      };
      memories.set(id, updated);
      return structuredClone(updated);
    },
    async remove(id) {
      memories.delete(id);
      return { id, removed: true };
    },
  };
}
