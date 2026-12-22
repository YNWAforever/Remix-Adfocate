import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Send, X } from "lucide-react";
import {
  AdminAuthError,
  patchMissionShortlist,
  type AdminShortlistSource,
  type AdminShortlistStatus,
} from "@/lib/admin";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { ShortlistBadge } from "./OperatorBadges";
import { useAdminText } from "@/lib/adminLabels";
import { formatAdminErrorMessage } from "./CreatorReviewRow";

type MissionShortlistRow = {
  creator_id: string;
  status: AdminShortlistStatus;
  source: AdminShortlistSource;
  notes: string | null;
  creators?: { display_name?: string | null };
};

const SOURCE_LABELS: Record<string, readonly [string, string]> = {
  manual: ["手動加入", "Added manually"],
  applicant: ["創作者申請", "Creator application"],
  match: ["系統配對", "Matched"],
  review_queue: ["審核列表", "Review queue"],
};

export function MissionShortlistPanel({ missionId, rows }: { missionId: string; rows: MissionShortlistRow[] }) {
  const queryClient = useQueryClient();
  const { tx } = useAdminText();
  const { reportAuthError } = useAdminAuth();
  const mutation = useMutation({
    mutationFn: ({ creatorId, status }: { creatorId: string; status: AdminShortlistStatus }) =>
      patchMissionShortlist(missionId, creatorId, { status }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin-mission-shortlist", missionId] });
      await queryClient.invalidateQueries({ queryKey: ["admin-creators-review"] });
    },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });

  return (
    <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-bold">{tx("入選名單", "Shortlist")}</h2>
        <span className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-sky)] px-2 py-0.5 text-xs font-bold">
          {tx(`${rows.length} 位創作者`, `${rows.length} creators`)}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-[var(--color-soft-ink)]">{tx("暫未有入選的創作者。", "No shortlisted creators yet.")}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const name = row.creators?.display_name ?? row.creator_id;
            return (
              <div
                key={row.creator_id}
                className="grid min-h-[64px] grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-heading font-bold">{name}</p>
                    <ShortlistBadge status={row.status} />
                  </div>
                  <p className="text-xs text-[var(--color-soft-ink)]">{SOURCE_LABELS[row.source] ? tx(...SOURCE_LABELS[row.source]) : row.source}</p>
                  {row.notes ? <p className="text-sm text-[var(--color-soft-ink)]">{row.notes}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={tx(`邀請 ${name}`, `Invite ${name}`)}
                    title={tx("邀請", "Invite")}
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ creatorId: row.creator_id, status: "invited" })}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={tx(`略過 ${name}`, `Dismiss ${name}`)}
                    title={tx("略過", "Dismiss")}
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ creatorId: row.creator_id, status: "dismissed" })}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-[var(--color-ink)] bg-white disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mutation.error ? (
        <p className="text-sm font-medium text-[var(--color-magenta)]">{formatAdminErrorMessage(mutation.error, tx)}</p>
      ) : null}
    </section>
  );
}
