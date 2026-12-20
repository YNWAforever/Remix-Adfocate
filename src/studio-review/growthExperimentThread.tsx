import type { ComponentType } from "react";
import { GrowthExperimentCapsule } from "@/components/studio/GrowthExperimentCapsule";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import type { GrowthExperimentClient } from "@/lib/studio/growthExperiment";

export function createReviewGrowthExperimentThread(client: GrowthExperimentClient): ComponentType<{
  overview: CreatorGrowthOverview;
  brandId: string | null;
  onAsk: (prompt: string) => boolean | void;
}> {
  return function GrowthExperimentThread(props) {
    return <GrowthExperimentCapsule {...props} client={client} placement="thread"/>;
  };
}