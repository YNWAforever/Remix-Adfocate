import { createFileRoute } from "@tanstack/react-router";
import { AdfocateBrandsPage } from "@/components/studio/AdfocateAudiencePages";

export const Route = createFileRoute("/_site/brands")({
  component: AdfocateBrandsPage,
});
