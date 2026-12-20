import { ApiError } from "@/lib/api";
import {
  isGrowthExperimentOutcome,
  normalizeGrowthExperimentDraft,
  normalizeGrowthExperimentReflection,
  type GrowthExperimentClient,
  type GrowthExperimentRecord,
  type GrowthExperimentState,
} from "@/lib/studio/growthExperiment";

type BrandExperimentState = { active: GrowthExperimentRecord | null; history: GrowthExperimentRecord[] };
const keyFor = (brandId: string | null) => brandId ?? "\u0000personal";
const empty = (): BrandExperimentState => ({ active: null, history: [] });

/** Tab-local, disconnected preview store. A fresh document starts with no saved experiments. */
export function createReviewGrowthExperimentClient(): GrowthExperimentClient {
  const brands = new Map<string, BrandExperimentState>();
  const requests = new Map<string, { key: string; fingerprint: string; recordId: string }>();
  const owned = (brandId: string | null) => brands.get(keyFor(brandId)) ?? empty();
  const read = (brandId: string | null): GrowthExperimentState => structuredClone(owned(brandId));

  return {
    async read(brandId) { return read(brandId); },
    async confirm({ brandId, requestId, draft }) {
      const normalized = normalizeGrowthExperimentDraft(draft);
      if (!normalized) throw new ApiError(400, "INVALID_GROWTH_EXPERIMENT", "The growth experiment is incomplete");
      const key = keyFor(brandId);
      const fingerprint = JSON.stringify(normalized);
      const prior = requests.get(requestId);
      if (prior) {
        const current = owned(brandId);
        if (prior.key !== key || prior.fingerprint !== fingerprint || prior.recordId !== current.active?.id) {
          throw new ApiError(409, "GROWTH_EXPERIMENT_REQUEST_MISMATCH", "A previous experiment request was changed");
        }
        return read(brandId);
      }
      const current = owned(brandId);
      if (current.active) throw new ApiError(409, "ACTIVE_GROWTH_EXPERIMENT", "Finish the active experiment first");
      const record: GrowthExperimentRecord = {
        ...normalized, id: crypto.randomUUID(), status: "active", confirmedAt: new Date().toISOString(), completedAt: null, outcome: null, reflection: null,
      };
      brands.set(key, { active: record, history: current.history });
      requests.set(requestId, { key, fingerprint, recordId: record.id });
      return read(brandId);
    },
    async complete({ brandId, id, outcome, reflection }) {
      if (!isGrowthExperimentOutcome(outcome)) throw new ApiError(400, "INVALID_GROWTH_EXPERIMENT_OUTCOME", "Choose a valid outcome");
      const current = owned(brandId);
      if (!current.active || current.active.id !== id) throw new ApiError(404, "GROWTH_EXPERIMENT_NOT_FOUND", "The active experiment was not found");
      const completed: GrowthExperimentRecord = {
        ...current.active, status: "completed", completedAt: new Date().toISOString(), outcome,
        reflection: normalizeGrowthExperimentReflection(reflection),
      };
      brands.set(keyFor(brandId), { active: null, history: [completed, ...current.history].slice(0, 5) });
      return read(brandId);
    },
    async undoComplete({ brandId, id }) {
      const current = owned(brandId);
      if (current.active) throw new ApiError(409, "ACTIVE_GROWTH_EXPERIMENT", "Finish the active experiment before changing an earlier result");
      const latest = current.history[0];
      if (!latest || latest.id !== id) throw new ApiError(404, "GROWTH_EXPERIMENT_NOT_FOUND", "The recorded experiment was not found");
      const restored: GrowthExperimentRecord = { ...latest, status: "active", completedAt: null, outcome: null, reflection: null };
      brands.set(keyFor(brandId), { active: restored, history: current.history.slice(1) });
      return read(brandId);
    },
  };
}