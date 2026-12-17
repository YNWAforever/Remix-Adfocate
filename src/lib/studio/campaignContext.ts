import type { CampaignContext, CampaignContextDraft } from "@/lib/planning/campaignContext";

export type CampaignContextClient = {
  read(brandId: string | null): Promise<{ campaign: CampaignContext | null }>;
  save(input: {
    requestId: string;
    brandId: string | null;
    expectedRevision: number;
    draft: CampaignContextDraft;
  }): Promise<CampaignContext>;
  remove(input: {
    requestId: string;
    brandId: string | null;
    expectedRevision: number;
  }): Promise<{ removed: true }>;
};
