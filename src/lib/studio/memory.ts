import { MAX_MEMORIES, MEMORY_LENGTH } from "./brand";

export const memoryCategories = ["voice", "audience", "workflow", "boundary", "preference"] as const;
export type MemoryCategory = typeof memoryCategories[number];
export const memoryCategoryNames: Record<MemoryCategory, [string, string]> = {
  voice: ["語氣", "Voice"],
  audience: ["受眾", "Audience"],
  workflow: ["流程", "Workflow"],
  boundary: ["界線", "Boundary"],
  preference: ["偏好", "Preference"],
};
export type MemoryStatus = "active" | "paused";
export type MemorySourceKind = "chat" | "manual" | "migrated";

export type StudioMemory = {
  id: string;
  brandId: string | null;
  text: string;
  category: MemoryCategory;
  status: MemoryStatus;
  sourceKind: MemorySourceKind;
  sourceThreadId: string | null;
  sourceMessageId: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
};

export type MemoryCreateInput = {
  requestId: string;
  brandId: string | null;
  text: string;
  category: MemoryCategory;
  sourceKind?: "chat" | "manual";
  sourceThreadId?: string | null;
  sourceMessageId?: string | null;
};

export type MemoryUpdateInput = {
  expectedRevision: number;
  text: string;
  category: MemoryCategory;
};

export type MemoryStatusInput = {
  expectedRevision: number;
  status: MemoryStatus;
};

export type MemoryHubClient = {
  list(brandId: string | null): Promise<{ memories: StudioMemory[] }>;
  create(input: MemoryCreateInput): Promise<StudioMemory>;
  update(id: string, input: MemoryUpdateInput): Promise<StudioMemory>;
  setStatus(id: string, input: MemoryStatusInput): Promise<StudioMemory>;
  remove(id: string): Promise<{ id: string; removed: true }>;
};

export function memoryTextKey(text: string) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function memoryCategoryFor(text: string): MemoryCategory {
  if (/avoid|never|disclos|boundary|唔好|不要|避免|不得|標示|界線/i.test(text)) return "boundary";
  if (/audience|受眾|客群|讀者|customer/i.test(text)) return "audience";
  if (/voice|tone|口語|語氣|廣東話|短句|caption|文案/i.test(text)) return "voice";
  if (/checklist|workflow|step|每次|流程|清單|步驟|format|platform/i.test(text)) return "workflow";
  return "preference";
}

export function memoryLimits() {
  return { max: MAX_MEMORIES, text: MEMORY_LENGTH };
}
