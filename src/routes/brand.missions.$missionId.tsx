import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { MissionEditor } from "@/components/admin/MissionEditor";
import { useBrandAuth } from "@/components/brand/BrandAuthContext";
import { BrandAuthError, brandKeys, fetchBrandMission, updateBrandMission } from "@/lib/brand";
import type { MissionDraftInput } from "@/lib/admin";

export const Route = createFileRoute("/brand/missions/$missionId")({ component: BrandMissionEdit });

function BrandMissionEdit() {
  const { missionId } = Route.useParams();
  const { brand, reportAuthError } = useBrandAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: brandKeys.mission(missionId), queryFn: () => fetchBrandMission(missionId), retry: false });
  useEffect(() => {
    if (q.error instanceof BrandAuthError) reportAuthError(q.error);
  }, [q.error, reportAuthError]);
  if (q.isLoading) return <p role="status" className="text-sm">載入中…</p>;
  if (q.error || !q.data) return <p className="text-sm text-[var(--color-soft-ink)]">無法載入任務。</p>;
  const mission = q.data.mission;
  return (
    <><h1>{mission.title}</h1><MissionEditor
      mode="edit"
      initial={mission}
      workspaces={[{ id: mission.workspace_id, name: brand.workspaceName }]}
      engaged={(mission.filled ?? 0) > 0}
      rewardsLocked={mission.status !== "draft"}
      onSave={async (body: MissionDraftInput) => {
        const res = await updateBrandMission(missionId, body).catch((error: unknown) => {
          if (error instanceof BrandAuthError) reportAuthError(error);
          throw error;
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["brand-missions"] }),
          qc.invalidateQueries({ queryKey: brandKeys.mission(missionId) }),
        ]);
        navigate({ to: "/brand/missions" });
        return res;
      }}
    /></>
  );
}
