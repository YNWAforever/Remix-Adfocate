import type { ComponentType } from "react";
import { RevisionChecklistCapsule } from "@/components/studio/RevisionChecklistCapsule";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import type { RevisionChecklistClient } from "@/lib/studio/revisionChecklist";

const REQUESTED = /(?:^|\n)(?:Help me address one reviewer-requested change in Creator Studio\.|請幫我處理一項品牌審核指出嘅修改)/;

export function createReviewRevisionChecklistThread(client: RevisionChecklistClient): ComponentType<{
  overview: CreatorGrowthOverview;
  brandId: string | null;
  onAsk: (prompt: string) => boolean | void;
  sourcePrompt?: string | null;
}> {
  return function RevisionChecklistThread({ sourcePrompt, ...props }) {
    if (!sourcePrompt || !REQUESTED.test(sourcePrompt)) return null;
    return <RevisionChecklistCapsule {...props} client={client} placement="thread"/>;
  };
}