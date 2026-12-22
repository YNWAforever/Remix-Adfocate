import { createFileRoute } from "@tanstack/react-router";
import { AdfocateHome } from "@/components/studio/AdfocateHome";

export const Route = createFileRoute("/_site/")({
  // adfocate.com/ is the company home for everyone, signed in or not (brand clients
  // included); studios live at /creator and /brand, reached from /login.
  component: AdfocateHome,
});
