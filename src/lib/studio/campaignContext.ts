import type { CampaignContext, CampaignContextDraft } from "@/lib/planning/campaignContext";

export type CampaignContextClient = {
  read(brandId: string | null): Promise<{ campaign: CampaignContext | null }>;
  isLatestChange(brandId: string | null, requestId: string): boolean;
  save(input: {
    requestId: string;
    brandId: string | null;
    expectedId?: string | null;
    expectedRevision: number;
    draft: CampaignContextDraft;
  }): Promise<CampaignContext>;
  remove(input: {
    expectedId: string;
    requestId: string;
    brandId: string | null;
    expectedRevision: number;
  }): Promise<{ removed: true }>;
};
