import { ApiError } from "@/lib/api";
import {
  CREATOR_STUDIO_PLAN_SCOPE,
} from "@/lib/planning/contracts";
import {
  createCampaignContext,
  normalizeCampaignDraft,
  type CampaignContext,
} from "@/lib/planning/campaignContext";
import type { CampaignContextClient } from "@/lib/studio/campaignContext";

type ReviewCampaignClient = CampaignContextClient & {
  current(brandId: string | null): CampaignContext | null;
};

type StoredRequest = { kind: "save" | "remove"; fingerprint: string; requestId: string };

function keyFor(brandId: string | null) {
  return brandId ?? "\u0000personal";
}

/** Tab-local campaign context used only by the isolated Studio preview. */
export function createReviewCampaignClient(): ReviewCampaignClient {
  const active = new Map<string, CampaignContext>();
  // Only the latest request per brand retains a fingerprint. Keep retired IDs
  // without old drafts so they cannot be replayed as fresh creations.
  const lastChange = new Map<string, StoredRequest>();
  const seen = new Set<string>();
  const invalid = (error: unknown) => new ApiError(
    400,
    "INVALID_CAMPAIGN_CONTEXT",
    error instanceof Error ? error.message : "Campaign context is invalid",
  );

  function owned(brandId: string | null) {
    return active.get(keyFor(brandId)) ?? null;
  }

  function checkRevision({ brandId, expectedId, expectedRevision }: {
    brandId: string | null; expectedId?: string | null; expectedRevision: number;
  }) {
    const activeCampaign = owned(brandId);
    if ((activeCampaign?.id ?? null) !== (expectedId ?? null) || (activeCampaign?.revision ?? 0) !== expectedRevision) {
      throw new ApiError(409, "STALE_CAMPAIGN_CONTEXT", "Campaign context changed");
    }
  }

  function isReplay(brandId: string | null, request: StoredRequest) {
    if (!seen.has(request.requestId)) return false;
    const latest = lastChange.get(keyFor(brandId));
    if (latest?.requestId !== request.requestId) {
      throw new ApiError(409, "STALE_CAMPAIGN_CONTEXT", "Campaign context changed");
    }
    if (latest.kind !== request.kind || latest.fingerprint !== request.fingerprint) {
      throw new ApiError(409, "CAMPAIGN_CONTEXT_REQUEST_MISMATCH", "Campaign context retry changed");
    }
    return true;
  }

  function record(brandId: string | null, request: StoredRequest) {
    seen.add(request.requestId);
    lastChange.set(keyFor(brandId), request);
  }

  function current(brandId: string | null) {
    const campaign = owned(brandId);
    return campaign ? structuredClone(campaign) : null;
  }

  return {
    current,
    isLatestChange(brandId, requestId) {
      return lastChange.get(keyFor(brandId))?.requestId === requestId;
    },
    async read(brandId) {
      return { campaign: current(brandId) };
    },
    async save(input) {
      const fingerprint = JSON.stringify({
        brandId: input.brandId,
        expectedId: input.expectedId ?? null,
        expectedRevision: input.expectedRevision,
        draft: input.draft,
      });
      const request = { kind: "save", fingerprint, requestId: input.requestId } as const;
      if (isReplay(input.brandId, request)) return structuredClone(owned(input.brandId)!);
      let draft;
      try {
        draft = normalizeCampaignDraft(input.draft);
      } catch (error) {
        throw invalid(error);
      }
      checkRevision(input);
      const current = owned(input.brandId);
      const campaign = createCampaignContext({
        scope: CREATOR_STUDIO_PLAN_SCOPE,
        id: current?.id ?? `campaign-${crypto.randomUUID()}`,
        revision: (current?.revision ?? 0) + 1,
        updatedAt: new Date().toISOString(),
        ...draft,
      });
      active.set(keyFor(input.brandId), campaign);
      record(input.brandId, request);
      return structuredClone(campaign);
    },
    async remove(input) {
      const fingerprint = JSON.stringify({
        brandId: input.brandId,
        expectedId: input.expectedId ?? null,
        expectedRevision: input.expectedRevision,
      });
      const request = { kind: "remove", fingerprint, requestId: input.requestId } as const;
      if (isReplay(input.brandId, request)) return { removed: true };
      checkRevision(input);
      if (!input.expectedId) throw new ApiError(409, "STALE_CAMPAIGN_CONTEXT", "Campaign context changed");
      active.delete(keyFor(input.brandId));
      record(input.brandId, request);
      return { removed: true };
    },
  };
}
