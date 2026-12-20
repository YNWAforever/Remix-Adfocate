import type { RevisionChecklistClient } from "@/lib/studio/revisionChecklist";

/** Tab-local preview storage. No network, account data or production persistence. */
export function createReviewRevisionChecklistClient(): RevisionChecklistClient {
  const byBrand = new Map<string | null, Set<string>>();
  const idsFor = (brandId: string | null) => [...(byBrand.get(brandId) ?? [])];
  return {
    async read(brandId, itemIds) {
      const valid = new Set(itemIds);
      const kept = idsFor(brandId).filter(id => valid.has(id));
      byBrand.set(brandId, new Set(kept));
      return kept;
    },
    async setChecked({ brandId, itemId, checked }) {
      const item = typeof itemId === "string" ? itemId.trim() : "";
      if (!item || item.length > 160) return idsFor(brandId);
      const next = new Set(byBrand.get(brandId) ?? []);
      if (checked) next.add(item);
      else next.delete(item);
      const bounded = new Set([...next].slice(-200));
      byBrand.set(brandId, bounded);
      return [...bounded];
    },
  };
}