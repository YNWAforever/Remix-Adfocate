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

type StoredRequest =
  | { kind: "save"; fingerprint: string; campaign: CampaignContext }
  | { kind: "remove"; fingerprint: string };

function keyFor(brandId: string | null) {
  return brandId ?? "\u0000personal";
}

/** Tab-local campaign context used only by the isolated Studio preview. */
export function createReviewCampaignClient(): ReviewCampaignClient {
  const active = new Map<string, CampaignContext>();
  const requests = new Map<string, StoredRequest>();
  const invalid = (error: unknown) => new ApiError(
    400,
    "INVALID_CAMPAIGN_CONTEXT",
    error instanceof Error ? error.message : "Campaign context is invalid",
  );

  function owned(brandId: string | null) {
    return active.get(keyFor(brandId)) ?? null;
  }

  function checkRevision(brandId: string | null, expectedRevision: number) {
    if ((owned(brandId)?.revision ?? 0) !== expectedRevision) {
      throw new ApiError(409, "STALE_CAMPAIGN_CONTEXT", "Campaign context changed");
    }
  }

  function current(brandId: string | null) {
    const campaign = owned(brandId);
    return campaign ? structuredClone(campaign) : null;
  }

  return {
    current,
    async read(brandId) {
      return { campaign: current(brandId) };
    },
    async save(input) {
      const fingerprint = JSON.stringify({
        brandId: input.brandId,
        expectedRevision: input.expectedRevision,
        draft: input.draft,
      });
      const previous = requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== "save" || previous.fingerprint !== fingerprint) {
          throw new ApiError(409, "CAMPAIGN_CONTEXT_REQUEST_MISMATCH", "Campaign context retry changed");
        }
        return structuredClone(previous.campaign);
      }
      let draft;
      try {
        draft = normalizeCampaignDraft(input.draft);
      } catch (error) {
        throw invalid(error);
      }
      checkRevision(input.brandId, input.expectedRevision);
      const current = owned(input.brandId);
      const campaign = createCampaignContext({
        scope: CREATOR_STUDIO_PLAN_SCOPE,
        id: current?.id ?? `campaign-${crypto.randomUUID()}`,
        revision: (current?.revision ?? 0) + 1,
        updatedAt: new Date().toISOString(),
        ...draft,
      });
      active.set(keyFor(input.brandId), campaign);
      requests.set(input.requestId, { kind: "save", fingerprint, campaign });
      return structuredClone(campaign);
    },
    async remove(input) {
      const fingerprint = JSON.stringify({
        brandId: input.brandId,
        expectedRevision: input.expectedRevision,
      });
      const previous = requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== "remove" || previous.fingerprint !== fingerprint) {
          throw new ApiError(409, "CAMPAIGN_CONTEXT_REQUEST_MISMATCH", "Campaign context retry changed");
        }
        return { removed: true };
      }
      checkRevision(input.brandId, input.expectedRevision);
      active.delete(keyFor(input.brandId));
      requests.set(input.requestId, { kind: "remove", fingerprint });
      return { removed: true };
    },
  };
}
