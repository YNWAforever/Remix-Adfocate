import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AdminAuthError,
  acceptApplication,
  adminKeys,
  declineApplication,
  fetchApplications,
  type Application,
} from "@/lib/admin";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { useAdminWorkspace } from "@/components/admin/AdminWorkspaceContext";
import { ReviewBadge, ShortlistBadge } from "@/components/operator/OperatorBadges";
import { useI18n } from "@/lib/i18n";
import { useAdminText } from "@/lib/adminLabels";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";

export const Route = createFileRoute("/admin/applications")({ component: ApplicationsTab });

function ApplicationsTab() {
  const { t } = useI18n();
  const { tx } = useAdminText();
  const { authed, reportAuthError } = useAdminAuth();
  const { workspace } = useAdminWorkspace();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const qc = useQueryClient();
  const apps = useQuery({
    queryKey: adminKeys.applications(workspace),
    queryFn: () => fetchApplications(workspace),
    enabled: authed,
    retry: false,
  });
  const visibleApps = useCanShowPreviousData(apps, adminKeys.applications(workspace)) ? apps.data : undefined;
  useEffect(() => {
    if (apps.error instanceof AdminAuthError) reportAuthError(apps.error);
  }, [apps.error, reportAuthError]);

  const decide = useMutation({
    mutationFn: ({ id, action, notes, requestId }: { id: string; action: "accept" | "decline"; notes?: string; workspace: string; requestId: string }) =>
      action === "accept" ? acceptApplication(id, requestId) : declineApplication(id, notes, requestId),
    onSuccess: (_data, variables) => qc.invalidateQueries({ queryKey: adminKeys.applications(variables.workspace) }),
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const decisionError = decide.variables?.workspace === workspace ? decide.error : null;
  const alreadyDecided = decisionError && "code" in decisionError && decisionError.code === "APPLICATION_DECIDED";

  if (apps.isLoading) return <p role="status" className="text-sm">{t("common.loading")}</p>;

  return (
    <div className="space-y-3">
      <RequestFeedback error={apps.error} stale={Boolean(visibleApps)} retry={() => void apps.refetch()} />
      <RequestFeedback error={decisionError} summary={alreadyDecided ? decisionError.message : undefined}
        retry={() => {
          if (decisionError && "status" in decisionError && decisionError.status === 409) void apps.refetch();
          else if (decide.variables?.workspace === workspace) {
            const command = decide.variables;
            const status = decisionError && "status" in decisionError ? Number(decisionError.status) : 0;
            // A lost response may already have saved this exact reason. Only a
            // definitive rejection permits a new command with the edited input.
            decide.mutate(status >= 400 && status < 500 ? { ...command, requestId: crypto.randomUUID(),
              ...(command.action === "decline" ? { notes: reasons[`${workspace}:${command.id}`] ?? command.notes } : {}) } : command);
          }
        }} />
      {!apps.isError && visibleApps?.applications.length === 0 && <p role="status" className="text-sm text-[var(--color-soft-ink)]">{t("app.admin.applicationsEmpty")}</p>}
      {visibleApps?.applications.map((a: Application) => (
        <div
          key={a.id}
          className="flex min-h-[88px] flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3"
        >
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-heading font-bold">{a.creators.display_name}</p>
              {a.creator_review?.status ? <ReviewBadge status={a.creator_review.status} /> : null}
              {a.mission_shortlist?.status ? (
                <ShortlistBadge status={a.mission_shortlist.status as "shortlisted" | "invited" | "dismissed" | "accepted" | "declined"} />
              ) : (
                <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">not shortlisted</span>
              )}
            </div>
            <p className="text-sm text-[var(--color-soft-ink)]">{a.missions.title}</p>
            {a.mission_id ? (
              <a href={`/operator/missions/${a.mission_id}`} className="text-xs font-bold underline">{tx("挑選創作者", "Mission selection")}</a>
            ) : null}
          </div>
          <div className="w-full space-y-2 sm:w-auto sm:max-w-md">
            <label className="block space-y-1 text-sm" htmlFor={`application-reason-${a.id}`}>
              <span>{tx("拒絕原因（上限 500 字）", "Decline reason (max 500 characters)")}</span>
              <textarea id={`application-reason-${a.id}`} value={reasons[`${workspace}:${a.id}`] ?? ""} maxLength={500}
                disabled={decide.isPending && decide.variables?.workspace === workspace && decide.variables.id === a.id}
                onChange={(event) => setReasons((previous) => ({ ...previous, [`${workspace}:${a.id}`]: event.target.value }))}
                className="min-h-20 w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-2 py-1" />
            </label>
            <div className="flex shrink-0 gap-2">
              <button aria-label={t("app.admin.applicationsAccept")} disabled={decide.isPending || apps.isError || apps.isFetching} onClick={() => decide.mutate({ id: a.id, action: "accept", workspace, requestId: crypto.randomUUID() })} className="min-h-11 rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-3 py-1 font-heading font-bold">{t("app.admin.applicationsAccept")}</button>
              <button aria-label={t("app.admin.applicationsDecline")} disabled={decide.isPending || apps.isError || apps.isFetching || !reasons[`${workspace}:${a.id}`]?.trim()} onClick={() => decide.mutate({ id: a.id, action: "decline", notes: reasons[`${workspace}:${a.id}`], workspace, requestId: crypto.randomUUID() })} className="min-h-11 rounded-full border-2 border-[var(--color-ink)] bg-white px-3 py-1 font-heading font-bold">{t("app.admin.applicationsDecline")}</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
