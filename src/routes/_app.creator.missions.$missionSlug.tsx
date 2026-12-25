import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { submissionInputError, validateSubmissionEvidence } from "@/lib/submissionEvidence";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Lightbulb } from "lucide-react";
import { useMission, useMyMissions, useJoinMission, useSubmitMission, useApplyMission, useMe, useMissionMatch, type MyMission } from "@/lib/queries/kocmax";
import { BadgePill } from "@/components/BadgePill";
import { SkeletonCard } from "@/components/SkeletonCard";
import { HookPanel } from "@/components/HookPanel";
import { MissionFacts } from "@/components/MissionFacts";
import { MissionBrief } from "@/components/MissionBrief";
import { MissionCommitmentSummary } from "@/components/MissionCommitmentSummary";
import { missionTypeLabelKey } from "@/lib/missionMeta";
import { categoryLabelKey } from "@/lib/labels";
import { useI18n } from "@/lib/i18n";
import { trackActivationEvent } from "@/lib/activationAnalytics";
import { ApiError } from "@/lib/api";
import { supportHref } from "@/lib/support";

export const Route = createFileRoute("/_app/creator/missions/$missionSlug")({ component: MissionDetail });
function usesActiveWorkspace(submission: MyMission): boolean {
  return submission.creator_workflow_mode === "active_workspace"
    || submission.missions.creator_workflow_mode === "active_workspace";
}


function MissionDetail() {
  const { missionSlug } = Route.useParams();
  const m = useMission(missionSlug);
  const mine = useMyMissions();
  const showSavedMissions = useCanShowPreviousData(mine, ["my-missions", "all"]);
  const join = useJoinMission(missionSlug);
  const apply = useApplyMission(missionSlug);
  const me = useMe();
  const matches = useMissionMatch();
  const { t, lang } = useI18n();
  const [showHooks, setShowHooks] = useState(false);
  const viewedMissions = useRef(new Set<string>());
  const activationTracked = useRef(false);
  const submissionScrolled = useRef(false);
  const hasOwnSubmission = Boolean(showSavedMissions && mine.data?.some((submission) => submission.missions.slug === missionSlug));
  // /my links legacy missions here with #my-submission; the section renders only after both queries load.
  useEffect(() => {
    if (submissionScrolled.current || !hasOwnSubmission || !m.data || window.location.hash !== "#my-submission") return;
    // Wait out the router's own scroll reset after navigation.
    const timer = window.setTimeout(() => {
      submissionScrolled.current = true;
      document.getElementById("my-submission")?.scrollIntoView({ block: "start" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [hasOwnSubmission, m.data]);
  const missionId = m.data?.id;
  const missionType = m.data?.mission_type;

  useEffect(() => {
    if (!missionId || !missionType) return;

    const viewKey = `${missionId}:${missionType}`;
    if (!viewedMissions.current.has(viewKey)) {
      viewedMissions.current.add(viewKey);
      trackActivationEvent("mission_viewed", {
        locale: lang,
        missionId,
        missionType,
      });
    }

    const isSuitable = matches.data?.some((match) => match.id === missionId && !match.locked) ?? false;
    if (!activationTracked.current && me.data?.onboarding_completed && isSuitable) {
      activationTracked.current = true;
      trackActivationEvent("creator_activated", {
        locale: lang,
        activationPath: "mission_viewed",
      });
    }
  }, [lang, matches.data, me.data?.onboarding_completed, missionId, missionType]);

  const STATUS_LABEL = useMemo<Record<string, string>>(
    () => ({
      applied: t("app.mission.statusApplicationPending"),
      joined: t("app.mission.statusJoined"),
      submitted: t("app.mission.statusWorkUnderReview"),
      under_review: t("app.mission.statusWorkUnderReview"),
      approved: t("app.mission.statusApproved"),
      rejected: t("app.mission.statusRejected"),
      expired: t("app.mission.statusExpired"),
      declined: t("app.mission.statusDeclined"),
    }),
    [t],
  );

  if (m.isLoading) return <div className="mx-auto max-w-lg p-4 lg:max-w-5xl"><SkeletonCard className="h-96" /></div>;
  const missing = m.error instanceof ApiError && m.error.status === 404;
  if (m.isError || !m.data) return (
    <div role="alert" className="flex flex-col items-center gap-4 p-8 text-center">
      <p className="text-sm text-[var(--color-magenta)]">{t(missing ? "app.mission.notFound" : "app.mission.loadError")}</p>
      {!missing && <button type="button" onClick={() => void m.refetch()} className="text-sm font-semibold underline">{t("common.retry")}</button>}
      <Link to="/creator/missions" className="text-sm underline">{t("app.mission.backToList")}</Link>
    </div>
  );

  const sub = showSavedMissions ? mine.data?.find((submission) => submission.missions.slug === missionSlug) : undefined;
  const isApplication = m.data.access_type === "application";
  // Mirrors the render condition of the pre-join commitment summary below.
  const showCommitment = m.data.status !== "closed" && showSavedMissions && !(mine.isError && !mine.data) && !mine.isLoading && !sub;
  const closedSupport = sub ? supportHref({ reason: "rejected_closed", submissionId: sub.id }) : null;


  return (
    <div className="mx-auto max-w-lg pb-6 lg:max-w-5xl">
      <header className="glass-panel sticky top-0 z-30 flex items-center gap-3 border-b-2 border-[var(--color-ink)] p-3">
        <Link to={window.location.hash === "#my-submission" ? "/creator/my-work" : "/creator/missions"} aria-label={t("common.back")} className="grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--color-ink)] bg-white"><ArrowLeft size={18} /></Link>
        <span className="truncate font-heading font-semibold" aria-hidden="true">{m.data.title}</span>
      </header>

      <div className="p-4 lg:grid lg:grid-cols-[1.5fr_1fr] lg:items-start lg:gap-6">
        <div className="lg:col-start-2 lg:row-start-1">
          <MissionFacts mission={m.data} creatorLevel={me.data?.level} isTrusted={me.data?.is_trusted} />
        </div>

        <div className="mt-4 space-y-4 lg:mt-0 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <div className="flex flex-wrap items-center gap-2">
            {m.data.category && <BadgePill>{t(categoryLabelKey(m.data.category))}</BadgePill>}
            <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-3 py-1 text-xs font-heading font-bold">{t(missionTypeLabelKey(m.data.mission_type))}</span>
          </div>
          <h1 className="font-display text-xl font-bold">{m.data.title}</h1>
          <MissionBrief mission={m.data} hideDeliverables={showCommitment} />
        </div>

        <div id="my-submission" className="mt-4 scroll-mt-20 space-y-4 lg:mt-0 lg:col-start-2 lg:row-start-2">
          {mine.isError && <RequestFeedback error={mine.error} stale={showSavedMissions && Boolean(mine.data)} retry={() => void mine.refetch()} />}
          {!showSavedMissions || (mine.isError && !mine.data) ? null : mine.isLoading ? <p role="status">{t("common.loading")}</p> : !sub ? showCommitment && (
            <>
              <MissionCommitmentSummary mission={m.data} locale={lang} />
              {isApplication ? (
                <button onClick={() => apply.mutate()} disabled={apply.isPending || mine.isError || mine.isFetching} className="btn-primary block w-full rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] py-3 text-center font-heading font-bold text-[var(--color-ink)]">{apply.isPending ? t("common.processing") : t("app.mission.applyCta")}</button>
              ) : (
                <button onClick={() => join.mutate()} disabled={join.isPending || mine.isError || mine.isFetching} className="btn-primary block w-full rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] py-3 text-center font-heading font-bold text-[var(--color-ink)]">{join.isPending ? t("common.processing") : t("app.mission.joinCta")}</button>
              )}
            </>
          ) : sub.status === "joined" ? (
            usesActiveWorkspace(sub) ? (
              <Link to="/creator/my-work/$submissionId" params={{ submissionId: sub.id }} className="btn-primary block w-full rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] py-3 text-center font-heading font-bold text-[var(--color-ink)]">{t("app.activeMission.route.continueMission")}</Link>
            ) : (
              <><p className="text-sm">{sub.review_notes}</p><LegacySubmissionForm key={sub.id} missionSlug={missionSlug} initialUrls={sub.content_urls} disabled={mine.isError || mine.isFetching} /></>
            )
          ) : sub.status === "rejected" && sub.resubmit_available !== false && (sub.resubmit_remaining ?? 0) > 0 ? (
            <>
              <section className="pastel-card space-y-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4">
                <p className="break-words text-sm">{t("app.mission.reviewReason", { reason: sub.review_notes?.trim() || t("app.mission.reviewReasonMissing") })}</p>
                <p className="text-sm text-[var(--color-soft-ink)]">{t("app.mission.revisionsLeft", { n: sub.resubmit_remaining ?? 0 })}</p>
              </section>
              <LegacySubmissionForm key={`${sub.id}:${sub.resubmit_count ?? 0}`} missionSlug={missionSlug} submissionId={sub.id} initialUrls={sub.content_urls} disabled={mine.isError || mine.isFetching} />
            </>
          ) : (
            <section className="pastel-card flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4">
              <span className="font-heading font-bold">{t("app.mission.statusLabel")}</span>
              <span className="font-display">{STATUS_LABEL[sub.status] ?? sub.status}{sub.status === "approved" ? ` · ${t("app.mission.pointsAwarded", { n: sub.points_awarded ?? 0 })}` : ""}</span>
              {(sub.status === "declined" || sub.status === "rejected") && <p className="w-full break-words text-sm">{t("app.mission.reviewReason", { reason: sub.review_notes?.trim() || t("app.mission.reviewReasonMissing") })}</p>}
              {sub.status === "rejected" && <p className="w-full text-sm text-[var(--color-soft-ink)]">{t("app.mission.rejectedClosed")}</p>}
              {sub.status === "rejected" && closedSupport && <a href={closedSupport} target="_blank" rel="noreferrer" className="w-full text-sm font-bold underline">{t("app.mission.supportCta")}</a>}
            </section>
          )}

          {(join.isError || apply.isError) && (() => {
            const err = (join.error ?? apply.error) as ApiError | null;
            const code = err instanceof ApiError ? err.code : null;
            if (code === "verification_required") {
              return (
                <div className="rounded-[var(--radius)] border-2 border-[var(--color-magenta)] bg-white p-3 text-sm text-[var(--color-magenta)]" role="alert">
                  <p>{t("app.mission.errorVerify")}</p>
                  <Link to="/creator/profile" className="mt-1 inline-block font-bold underline">{t("app.social.verifyNow")}</Link>
                </div>
              );
            }
            const messageMap: Record<string, string> = {
              level_locked: t("app.mission.errorLevelLocked"),
              mission_full: t("app.mission.errorMissionFull"),
              closed: t("app.mission.errorClosed"),
              not_open: t("app.mission.errorClosed"),
              already_joined: t("app.mission.errorAlreadyJoined"),
              already_applied: t("app.mission.errorAlreadyApplied"),
              not_application: t("app.mission.errorNotApplication"),
            };
            const msg = code && messageMap[code] ? messageMap[code] : t("app.mission.actionError");
            return <p className="rounded-[var(--radius)] border-2 border-[var(--color-magenta)] bg-white p-3 text-sm text-[var(--color-magenta)]" role="alert">{msg}</p>;
          })()}

          {!isApplication && (
            <>
              <button
                onClick={() => setShowHooks((visible) => !visible)}
                className="flex w-full items-center justify-center gap-2 rounded-full border-2 border-[var(--color-ink)] bg-white py-3 text-center font-heading font-bold text-[var(--color-ink)]"
              >
                <Lightbulb size={18} aria-hidden /> {t("app.mission.hooksCta")}
              </button>
              {showHooks && <HookPanel missionSlug={missionSlug} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function LegacySubmissionForm({ missionSlug, submissionId, initialUrls = [], disabled = false }: { missionSlug: string; submissionId?: string; initialUrls?: string[]; disabled?: boolean }) {
  const submit = useSubmitMission(missionSlug);
  const { t } = useI18n();
  const inputId = useId();
  const [urls, setUrls] = useState(initialUrls.join("\n"));
  const [validationError, setValidationError] = useState("");
  const submitCode = submit.error instanceof ApiError ? submit.error.code : null;
  const errorSupport = submitCode === "deadline_passed"
    ? supportHref({ reason: "deadline", submissionId })
    : submitCode === "revision_limit_reached"
      ? supportHref({ reason: "revision_limit", submissionId })
      : null;

  async function submitUrls() {
    if (disabled || submit.isPending) return;
    const list = urls.split("\n").map((url) => url.trim()).filter(Boolean);
    const evidence = validateSubmissionEvidence(list);
    if (!evidence.ok) { setValidationError(t("app.mission.errorInvalidUrls")); return; }
    if (submissionInputError(evidence.urls)) { setValidationError(t("app.mission.errorSubmissionLimits")); return; }
    setValidationError("");
    try { await submit.mutateAsync({ content_urls: evidence.urls, request_id: crypto.randomUUID() }); setUrls(""); }
    catch { /* Mutation error is rendered below; retain the input. */ }
  }

  return (
    <section className="pastel-card space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4">
      <h3 id={inputId} className="font-heading font-bold">{t("app.mission.yourSubmission")}</h3>
      {validationError && <p role="alert">{validationError}</p>}
      {submitCode === "revision_limit_reached" ? (
        <p role="alert">{t("app.mission.errorRevisionLimit")}</p>
      ) : submitCode === "deadline_passed" ? (
        <p role="alert">{t("app.mission.errorDeadlinePassed")}</p>
      ) : submitCode === "schema_not_ready" ? (
        <p role="alert">{t("app.mission.errorNotReady")}</p>
      ) : (
        <RequestFeedback error={submit.error} />
      )}
      {errorSupport && <a href={errorSupport} target="_blank" rel="noreferrer" className="font-bold underline">{t("app.mission.supportCta")}</a>}
      <textarea aria-labelledby={inputId} value={urls} onChange={(event) => setUrls(event.target.value)} rows={3} placeholder={t("app.mission.urlPlaceholder")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-sm" />
      <button onClick={submitUrls} disabled={disabled || submit.isPending} className="btn-primary block w-full rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] py-3 text-center font-heading font-bold text-[var(--color-ink)]">{submit.isPending ? t("app.mission.submitting") : t("app.mission.submitContent")}</button>
    </section>
  );
}
