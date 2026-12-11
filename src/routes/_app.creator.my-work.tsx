import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/creator/my-work")({ component: MyMissionsLayout });

function MyMissionsLayout() {
  return <Outlet />;
}
