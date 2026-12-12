export const brandFields = {
  name: 80,
  business: 500,
  audience: 300,
  voice: 300,
  visual: 300,
  platforms: 200,
  guidelines: 500,
} as const;

export const MAX_MEMORIES = 20;
export const MEMORY_LENGTH = 240;

export type BrandProfile = Record<keyof typeof brandFields, string> & {
  memoryEnabled: boolean;
  memories: string[];
};
export type StudioBrand = {
  id: string | null;
  revision: number;
  profile: BrandProfile;
};

export const defaultBrand: StudioBrand = {
  id: null, revision: 0,
  profile: { name: "", business: "", audience: "", voice: "", visual: "", platforms: "", guidelines: "", memoryEnabled: true, memories: [] },
};

export function parseBrandProfile(value: unknown): BrandProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const profile = value as Record<string, unknown>;
  const { memories, memoryEnabled } = profile;
  if (typeof memoryEnabled !== "boolean" || !Array.isArray(memories) || memories.length > MAX_MEMORIES) return null;
  if (memories.some(m => typeof m !== "string" || !m.trim() || m.length > MEMORY_LENGTH || m.includes("\0"))) return null;
  const result: BrandProfile = { ...defaultBrand.profile, memoryEnabled, memories: [...new Set(memories.map(m => m.trim()))] };
  for (const key of Object.keys(brandFields) as (keyof typeof brandFields)[]) {
    const text = profile[key];
    if (typeof text !== "string" || text.length > brandFields[key] || text.includes("\0")) return null;
    result[key] = text.trim();
  }
  return result;
}

// Never send disabled memories, settings flags, owner identifiers or revisions to the model.
export function brandContext(profile: BrandProfile) {
  const { memoryEnabled, memories, ...fields } = profile;
  const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value.length));
  return { ...data, ...(memoryEnabled && memories.length ? { preferences: memories } : {}) };
}
