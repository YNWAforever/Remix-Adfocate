import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AdminAuthError,
  adminKeys,
  approveSubmission,
  fetchSubmissions,
  rejectSubmission,
  requestLegacyEvidenceCorrection,
  type Submission,
} from "@/lib/admin";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { useAdminWorkspace } from "@/components/admin/AdminWorkspaceContext";
import { useI18n } from "@/lib/i18n";
import { PARTICIPATION_STATUS_LABELS, useAdminText } from "@/lib/adminLabels";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { validateSubmissionEvidence } from "@/lib/submissionEvidence";

export const Route = createFileRoute("/admin/submissions")({ component: SubmissionsTab });

function SubmissionsTab() {
  const { t } = useI18n();
  const { authed, reportAuthError } = useAdminAuth();
  const { workspace } = useAdminWorkspace();
  const qc = useQueryClient();
  const submissionId = new URLSearchParams(window.location.search).get("submission_id") ?? "";
  const [overdueOnly, setOverdueOnly] = useState(false);
  const subs = useQuery({
    queryKey: [...adminKeys.submissions("submitted", workspace, overdueOnly), submissionId],
    queryFn: () => fetchSubmissions("submitted", workspace, submissionId, overdueOnly),
    enabled: authed,
    retry: false,
  });
  const visibleSubs = useCanShowPreviousData(subs, [...adminKeys.submissions("submitted", workspace, overdueOnly), submissionId]) ? subs.data : undefined;
  useEffect(() => {
    if (subs.error instanceof AdminAuthError) reportAuthError(subs.error);
  }, [subs.error, reportAuthError]);

  if (subs.isLoading) return <p className="text-sm">{t("common.loading")}</p>;
  const overdueCount = visibleSubs?.overdue_count ?? 0;
  const empty = !subs.isError && visibleSubs?.submissions.length === 0;

  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-pressed={overdueOnly}
        onClick={() => setOverdueOnly((value) => !value)}
        className={`rounded-full border-2 border-[var(--color-ink)] px-3 py-1 text-sm font-heading font-bold ${overdueOnly ? "bg-[var(--color-magenta)] text-white" : "bg-white"}`}
      >
        {t("app.admin.submissionsOverdueFilter")}{overdueCount > 0 ? ` · ${overdueCount}` : ""}
      </button>
      <RequestFeedback error={subs.error} stale={Boolean(visibleSubs)} retry={() => void subs.refetch()} />
      {empty && <p className="text-sm text-[var(--color-soft-ink)]">{t("app.admin.submissionsEmpty")}</p>}
      {visibleSubs?.submissions.map((s) => (
        <SubmissionCard
          key={s.id}
          submission={s}
          onAuthError={reportAuthError}
          onDone={() => qc.invalidateQueries({ queryKey: adminKeys.submissions("submitted", workspace) })}
        />
      ))}
    </div>
  );
}

function SubmissionCard({ submission, onDone, onAuthError }: {
  submission: Submission;
  onDone: () => void;
  onAuthError: (error: unknown) => void;
}) {
  const { t } = useI18n();
  const { tx, label } = useAdminText();
  const [rating, setRating] = useState("");
  const [notes, setNotes] = useState("");
  const correctionCommand = useRef<{ note: string; requestId: string; expectedRevision: number } | null>(null);
  const correction = useMutation({ mutationFn: () => {
    // Unknown outcomes must replay the whole command, including the reason.
    correctionCommand.current ??= { note: notes.trim(), requestId: crypto.randomUUID(), expectedRevision: submission.evidence_revision ?? 0 };
    return requestLegacyEvidenceCorrection(submission.id, correctionCommand.current);
  }, onSuccess: () => { correctionCommand.current = null; onDone(); },
  onError: (error) => {
    // SQL confirms that a stale command did not run. A retry after refreshing
    // starts a new command; unknown outcomes retain the original receipt key.
    if ("code" in error && error.code === "EVIDENCE_STALE") correctionCommand.current = null;
    if (error instanceof AdminAuthError) onAuthError(error);
  } });
  const approve = useMutation({
    mutationFn: () => approveSubmission(submission.id, { notes: notes || undefined, rating: rating ? Number(rating) : undefined }),
    onSuccess: onDone,
    onError: (error) => { if (error instanceof AdminAuthError) onAuthError(error); },
  });
  const reject = useMutation({
    mutationFn: () => rejectSubmission(submission.id, notes.trim()),
    onSuccess: onDone,
    onError: (error) => { if (error instanceof AdminAuthError) onAuthError(error); },
  });
  const busy = approve.isPending || reject.isPending || correction.isPending;
  const evidence = validateSubmissionEvidence(submission.content_urls);
  const validEvidence = evidence.ok && submission.legacy_evidence_sql_valid !== false;
  const actionable = submission.status === "submitted" || submission.status === "under_review";
  const readOnlyLabel = submission.status === "joined"
    ? tx("等待提交", "Awaiting submission")
    : submission.status === "applied"
      ? tx("等待申請審核", "Awaiting application review")
      : tx("只供檢視", "Read-only");

  return (
    <div className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-heading font-bold">
          {submission.creators.display_name}
          {actionable && submission.overdue && <span className="ml-2 rounded-full bg-[var(--color-magenta)] px-2 py-0.5 text-xs font-bold text-white">{t("app.admin.submissionsOverdueBadge")}</span>}
        </p>
        <p className="text-sm text-[var(--color-soft-ink)]">
          {submission.missions.title}
          <span className="ml-2 rounded-full border border-[var(--color-ink)] px-2 py-0.5 text-xs font-bold">
            {label(PARTICIPATION_STATUS_LABELS, submission.status)}
          </span>
        </p>
      </div>
      {actionable && <RequestFeedback error={approve.error ?? reject.error ?? correction.error}
        retry={correction.error && "code" in correction.error && correction.error.code === "EVIDENCE_STALE" ? onDone : undefined} />}
      {actionable && !validEvidence && <p role="alert">{tx("作品網址無效，請先要求創作者修正。", "Invalid work URL. Request correction before approval.")}</p>}
      {actionable && !validEvidence && <button type="button" disabled={busy || (!correctionCommand.current && !notes.trim())} onClick={() => correction.mutate()} className="font-bold underline">{tx("要求修正網址", "Request correction")}</button>}
      <ul className="space-y-1 text-sm">
        {submission.content_urls.map((url) => (
          <li key={url}>
            {validateSubmissionEvidence([url]).ok ? <a href={url} target="_blank" rel="noreferrer" className="font-bold underline break-all">{url}</a> : <span className="break-all">{url}</span>}
          </li>
        ))}
      </ul>
      {actionable ? <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t("app.admin.submissionsRatingLabel")} value={rating} onChange={(e) => setRating(e.target.value)} className="h-9 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white px-2 text-sm">
          <option value="">{t("app.admin.submissionsRatingPlaceholder")}</option>
          <option value="1">1★</option>
          <option value="2">2★</option>
          <option value="3">3★</option>
          <option value="4">4★</option>
          <option value="5">5★</option>
        </select>
        <input aria-label={t("app.admin.submissionsNotesLabel")} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("app.admin.submissionsNotesPlaceholder")} className="h-9 min-w-0 flex-1 rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-2 text-sm" />
        <button aria-label={t("app.admin.submissionsApprove")} disabled={busy || !validEvidence} onClick={() => { if (validEvidence) approve.mutate(); }} className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-3 py-1 font-heading font-bold">{t("app.admin.submissionsApprove")}</button>
        <button aria-label={t("app.admin.submissionsDecline")} disabled={busy || !notes.trim()} onClick={() => { if (window.confirm(t("app.admin.submissionsDeclineConfirm"))) reject.mutate(); }} className="rounded-full border-2 border-[var(--color-ink)] bg-white px-3 py-1 font-heading font-bold">{t("app.admin.submissionsDecline")}</button>
      </div> : <p className="text-sm text-[var(--color-soft-ink)]">{readOnlyLabel}</p>}
    </div>
  );
}
