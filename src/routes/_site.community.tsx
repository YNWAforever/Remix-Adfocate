import { createFileRoute } from "@tanstack/react-router";
import { AdfocateCommunityPage } from "@/components/studio/AdfocateCommunityPage";

export const Route = createFileRoute("/_site/community")({
  component: AdfocateCommunityPage,
});
