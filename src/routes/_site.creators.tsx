import { createFileRoute } from "@tanstack/react-router";
import { AdfocateCreatorsPage } from "@/components/studio/AdfocateAudiencePages";

export const Route = createFileRoute("/_site/creators")({
  component: AdfocateCreatorsPage,
});
