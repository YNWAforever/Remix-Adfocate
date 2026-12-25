import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { DeliverableNavigator } from "@/components/active-mission/DeliverableNavigator";
import { DraftEditor } from "@/components/active-mission/DraftEditor";
import { FulfillmentCard } from "@/components/active-mission/FulfillmentCard";
import { ProofAttemptHistory } from "@/components/active-mission/ProofAttemptHistory";
import { RewardPendingCard } from "@/components/active-mission/RewardPendingCard";
import { RewardSettledCard } from "@/components/active-mission/RewardSettledCard";
import { ProofSubmissionForm, type ProofEvidenceAsset } from "@/components/active-mission/ProofSubmissionForm";
import { PublicationInstructions } from "@/components/active-mission/PublicationInstructions";
import { MissionPublishEntryHost } from "@/components/active-mission/MissionPublishEntry";
import { VersionTimeline } from "@/components/active-mission/VersionTimeline";
import { WorkspaceHeader } from "@/components/active-mission/WorkspaceHeader";
import { deriveNextAction, type PublicationProofAttemptView } from "@/lib/activeMission";
import { ApiError, apiFetch } from "@/lib/api";
import { trackActivationEvent } from "@/lib/activationAnalytics";
import {
  creatorPublicationTimingBucket,
  publicationAnalyticsBase,
  publicationMetadataStatus,
} from "@/lib/publicationProofAnalytics";
import { useI18n } from "@/lib/i18n";
import { creatorRewardExperience } from "@/lib/rewardHandoff";
import {
  useActiveMissionWorkspace,
  useConfirmMissionReceipt,
  useCreateDraftAssetGrant,
  useFinalizeDraftAsset,
  useMissionPublication,
  useProofEvidenceUpload,
  useSubmitPublicationProof,
  useSaveMissionDraft,
  useSubmitMissionWorkItem,
  type DraftAssetUploadGrant,
  type CreateProofEvidenceGrantInput,
} from "@/lib/queries/activeMission";
import { supabase } from "@/lib/supabase";
import { STUDIO_SHELL } from "@/lib/features";
import { StudioProgress } from "@/components/studio/StudioPrimitives";

type CreatorWorkspaceSearch = { item?: string };

const PUBLICATION_STATES = new Set([
  "approved_to_publish",
  "proof_submitted",
  "proof_under_review",
  "proof_correction_requested",
  "proof_verified",
]);

const PUBLICATION_STATE_LABEL_KEYS = {
  approved_to_publish: "app.activeMission.publication.status.ready",
  proof_submitted: "app.activeMission.publication.status.submitted",
  proof_under_review: "app.activeMission.publication.status.underReview",
  proof_correction_requested: "app.activeMission.publication.status.correctionRequested",
  proof_verified: "app.activeMission.publication.status.verified",
} as const;

type ProofEvidenceGrant = {
  asset: { id: string; storageObjectPath: string };
  token: string;
};

type DraftUploadAttempt = { submissionId: string; workItemId: string; asset: DraftAssetUploadGrant["asset"]; checksum: string };

function isProofEvidenceMimeType(value: string): value is CreateProofEvidenceGrantInput["contentType"] {
  return ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/quicktime", "video/webm"].includes(value);
}

export const Route = createFileRoute("/_app/creator/my-work/$submissionId")({
  validateSearch: (search: Record<string, unknown>): CreatorWorkspaceSearch => ({
    ...(typeof search.item === "string" && search.item.trim() ? { item: search.item } : {}),
  }),
  component: CreatorMissionWorkspace,
});

async function sha256(file: File): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function errorKind(error: unknown): "missing" | "forbidden" | "recoverable" {
  if (error instanceof ApiError && (error.status === 404 || error.code === "WORKFLOW_NOT_FOUND")) return "missing";
  if (error instanceof ApiError && (error.status === 403 || error.code === "NOT_AUTHORIZED")) return "forbidden";
  return "recoverable";
}

export function CreatorMissionWorkspace() {
  const { t, lang } = useI18n();
  const { submissionId } = Route.useParams();
  const search = useSearch({ from: "/_app/creator/my-work/$submissionId" });
  const navigate = useNavigate({ from: "/creator/my-work/$submissionId" });
  const workspaceQuery = useActiveMissionWorkspace(submissionId);
  const saveDraft = useSaveMissionDraft(submissionId);
  const confirmReceipt = useConfirmMissionReceipt(submissionId);
  const createGrant = useCreateDraftAssetGrant(submissionId);
  const finalizeAsset = useFinalizeDraftAsset(submissionId);
  const draftUploads = useRef(new WeakMap<File, DraftUploadAttempt>());
  const submitItem = useSubmitMissionWorkItem(submissionId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const evidenceUpload = useProofEvidenceUpload(submissionId);
  const proofSubmit = useSubmitPublicationProof(submissionId);
  const [proofEvidence, setProofEvidence] = useState<ProofEvidenceAsset[]>([]);
  const [failedProofRetry, setFailedProofRetry] = useState<unknown>(null);
  const clearProofConflict = proofSubmit.clearConflict;
  const proofEvidenceScope = useRef<string | null>(null);
  const instructionAnalyticsRef = useRef(new Set<string>());
  const proofFormAnalyticsRef = useRef(new Set<string>());
  const editorRef = useRef<HTMLDivElement>(null);
  const proofTargetRef = useRef<HTMLDivElement>(null);
  const workspace = workspaceQuery.data;
  const pendingReward = workspace?.pendingReward ?? null;
  const rewardExperience = workspace
    ? creatorRewardExperience(workspace.workflow.state, pendingReward)
    : null;
  const showRewardExperience = rewardExperience !== null;

  const nextAction = workspace ? deriveNextAction(workspace) : null;
  const validSearchId = workspace?.workItems.some(({ id }) => id === search.item) ? search.item! : null;
  const validSelectedId = workspace?.workItems.some(({ id }) => id === selectedId) ? selectedId : null;
  const rewardHistoryId = showRewardExperience && workspace
    ? workspace.workItems.find((item) => item.required && item.state === "proof_verified")?.id
      ?? workspace.workItems.find((item) => item.state === "proof_verified")?.id
      ?? workspace.workItems.find((item) => item.required && PUBLICATION_STATES.has(item.state))?.id
      ?? workspace.workItems.find((item) => PUBLICATION_STATES.has(item.state))?.id
      ?? null
    : null;
  const defaultId = workspace
    ? rewardHistoryId
      ?? (workspace.workItems.some(({ id }) => id === nextAction?.workItemId) ? nextAction?.workItemId : null)
      ?? workspace.workItems[0]?.id
      ?? null
    : null;
  const activeId = validSearchId ?? validSelectedId ?? defaultId;
  const activeItem = workspace?.workItems.find(({ id }) => id === activeId) ?? null;
  const publicationWorkItemId = activeItem && PUBLICATION_STATES.has(activeItem.state)
    ? activeItem.id
    : "";
  const publicationQuery = useMissionPublication(submissionId, publicationWorkItemId);
  const publication = publicationQuery.data;

  useEffect(() => {
    if (!activeId || selectedId === activeId) return;
    setSelectedId(activeId);
  }, [activeId, selectedId]);
  useEffect(() => {
    if (proofEvidenceScope.current === publicationWorkItemId) return;
    proofEvidenceScope.current = publicationWorkItemId;
    setProofEvidence([]);
  }, [publicationWorkItemId]);

  useEffect(() => {
    clearProofConflict?.();
  }, [publicationWorkItemId, clearProofConflict]);

  useEffect(() => {
    if (!publication || instructionAnalyticsRef.current.has(publication.workItemId)) return;
    const analytics = publicationAnalyticsBase({
      locale: lang,
      missionType: workspace?.mission.missionType,
      platform: publication.platform,
      state: publication.state,
    });
    if (!analytics) return;
    instructionAnalyticsRef.current.add(publication.workItemId);
    trackActivationEvent("publication_instructions_viewed", analytics);
  }, [lang, publication, workspace?.mission.missionType]);

  if (workspaceQuery.isLoading) {
    return (

    <div aria-label={t("app.activeMission.route.loading")} role="status" className="mx-auto w-full max-w-6xl p-4 sm:p-6">
        <div className="h-44 animate-pulse rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white" />
      </div>
    );
  }

  if (workspaceQuery.isError || !workspace) {
    const kind = errorKind(workspaceQuery.error);
    if (kind === "missing") return <WorkspaceProblem title={t("app.activeMission.route.notFoundTitle")} body={t("app.activeMission.route.notFoundBody")} />;
    if (kind === "forbidden") return <WorkspaceProblem title={t("app.activeMission.route.deniedTitle")} body={t("app.activeMission.route.deniedBody")} />;
    return (
      <WorkspaceProblem title={t("app.activeMission.route.loadErrorTitle")} body={t("app.activeMission.route.loadErrorBody")}>
        <button type="button" onClick={() => void workspaceQuery.refetch()} className="min-h-11 rounded-full border-2 border-[var(--color-ink)] px-5 py-2 font-bold">{t("app.activeMission.route.tryAgain")}</button>
      </WorkspaceProblem>
    );
  }

  if (workspace.workItems.length === 0 || !activeItem || !nextAction) {
    return <WorkspaceProblem title={t("app.activeMission.route.setupTitle")} body={t("app.activeMission.route.setupBody")} alert />;
  }

  function selectItem(workItemId: string) {
    setSelectedId(workItemId);
    void navigate({ search: (current) => ({ ...current, item: workItemId }), replace: true });
  }

  async function uploadFile(file: File) {
    const workItemId = activeItem!.id;
    const abandon = (asset: DraftAssetUploadGrant["asset"]) =>
      apiFetch<{ abandoned: boolean }>(`/my-missions/${submissionId}/work-items/${workItemId}/assets/${asset.id}/abandon`, {
        method: "POST", body: JSON.stringify({ storageObjectPath: asset.storageObjectPath }),
      }).catch(() => undefined);
    const terminal = (error: unknown) => error instanceof ApiError
      && (error.code === "WRONG_STATE" || error.code === "WORKFLOW_NOT_FOUND");
    let attempt = draftUploads.current.get(file);
    if (!attempt || attempt.submissionId !== submissionId || attempt.workItemId !== workItemId) {
      const checksum = await sha256(file);
      const grant = await createGrant.mutateAsync({ workItemId, fileName: file.name, contentType: file.type, sizeBytes: file.size }) as DraftAssetUploadGrant;
      try {
        const uploaded = await supabase.storage.from("mission-draft-assets").uploadToSignedUrl(
          grant.asset.storageObjectPath, grant.token, file, { contentType: file.type, upsert: false },
        );
        if (uploaded.error) throw uploaded.error;
      } catch (error) {
        await abandon(grant.asset);
        throw error;
      }
      attempt = { submissionId, workItemId, asset: grant.asset, checksum };
      draftUploads.current.set(file, attempt);
    }
    const input = { workItemId, assetId: attempt.asset.id, checksum: attempt.checksum };
    try {
      await finalizeAsset.mutateAsync(input);
    } catch (error) {
      const cleanup = await abandon(attempt.asset);
      if (cleanup?.abandoned || terminal(error)) {
        draftUploads.current.delete(file);
        throw error;
      }
      if (cleanup?.abandoned !== false) throw error;
      try {
        await finalizeAsset.mutateAsync(input);
      } catch (retryError) {
        if (terminal(retryError)) draftUploads.current.delete(file);
        throw retryError;
      }
    }
    draftUploads.current.delete(file);
  }

  async function uploadProofEvidence(file: File) {
    if (!publication || !isProofEvidenceMimeType(file.type)) throw new Error("Unsupported proof evidence");
    const temporaryId = `upload-${crypto.randomUUID()}`;
    setProofEvidence((current) => [...current, { id: temporaryId, name: file.name, status: "uploading" }]);
    try {
      const grant = await evidenceUpload.createGrant.mutateAsync({
        workItemId: publication.workItemId,
        expectedState: publication.state,
        expectedRevision: publication.revision,
        idempotencyKey: crypto.randomUUID(),
        fileName: file.name,
        contentType: file.type,
        sizeBytes: file.size,
      }) as ProofEvidenceGrant;
      const uploaded = await supabase.storage.from("mission-publication-proof-assets").uploadToSignedUrl(
        grant.asset.storageObjectPath,
        grant.token,
        file,
        { contentType: file.type, upsert: false },
      );
      if (uploaded.error) throw uploaded.error;
      await evidenceUpload.finalize.mutateAsync({
        workItemId: publication.workItemId,
        assetId: grant.asset.id,
        expectedState: publication.state,
        expectedRevision: publication.revision,
        idempotencyKey: crypto.randomUUID(),
        checksum: await sha256(file),
      });
      setProofEvidence((current) => current.map((asset) =>
        asset.id === temporaryId
          ? { id: grant.asset.id, name: file.name, status: "uploaded" }
          : asset));
    } catch (error) {
      setProofEvidence((current) => current.map((asset) =>
        asset.id === temporaryId
          ? { ...asset, status: "failed" }
          : asset));
      throw error;
    }
  }

  const showPublicationForm = publication?.state === "approved_to_publish"
    || publication?.state === "proof_correction_requested";
  const proofConflict = proofSubmit.conflict;
  const canRetryPreservedProof = proofConflict?.currentPublication.state === "approved_to_publish"
    || proofConflict?.currentPublication.state === "proof_correction_requested";

  function trackSuccessfulProofOutcome(
    attempt: PublicationProofAttemptView,
    platform: unknown,
  ): number {
    const analytics = publicationAnalyticsBase({
      locale: lang,
      missionType: workspace?.mission.missionType,
      platform,
      state: "proof_submitted",
    });
    if (!analytics) return attempt.attemptNumber;
    const metadataStatus = publicationMetadataStatus(attempt.metadataStatus);
    const properties = {
      ...analytics,
      timingBucket: attempt.submittedLate ? "late" as const : "on_time" as const,
      attemptNumber: attempt.attemptNumber,
      urlCount: 1 + attempt.additionalUrls.length,
      evidenceCount: attempt.evidence.length,
      lateness: attempt.submittedLate ? "late" as const : "on_time" as const,
      metadataStatus,
    };
    trackActivationEvent(
      attempt.attemptNumber > 1
        ? "publication_proof_resubmitted"
        : "publication_proof_submitted",
      properties,
    );
    if (attempt.metadataStatus === "unavailable") {
      trackActivationEvent("publication_proof_metadata_unavailable", {
        ...analytics,
        attemptNumber: attempt.attemptNumber,
        metadataStatus: "unavailable",
      });
    }
    return attempt.attemptNumber;
  }
  async function retryPreservedProof() {
    if (!proofConflict || !canRetryPreservedProof) return;
    setFailedProofRetry(null);
    let result;
    try {
      result = await proofSubmit.mutateAsync({
        ...proofConflict.localProof,
        expectedState: proofConflict.currentPublication.state,
        expectedRevision: proofConflict.currentPublication.revision,
        idempotencyKey: crypto.randomUUID(),
      });
    } catch {
      setFailedProofRetry(proofConflict.localProof);
      return;
    }
    const attemptNumber = trackSuccessfulProofOutcome(
      result.attempt,
      proofConflict.currentPublication.platform,
    );
    const analytics = publicationAnalyticsBase({
      locale: lang,
      missionType: workspace?.mission.missionType,
      platform: proofConflict.currentPublication.platform,
      state: proofConflict.currentPublication.state,
    });
    if (!analytics) return;
    trackActivationEvent("publication_proof_recovery_used", {
      ...analytics,
      attemptNumber,
      recoveryCategory: "stale_conflict",
    });
  }

  function trackProofFormStart() {
    if (!publication || proofFormAnalyticsRef.current.has(publication.workItemId)) return;
    const analytics = publicationAnalyticsBase({
      locale: lang,
      missionType: workspace?.mission.missionType,
      platform: publication.platform,
      state: publication.state,
    });
    if (!analytics) return;
    proofFormAnalyticsRef.current.add(publication.workItemId);
    trackActivationEvent("publication_proof_form_started", {
      ...analytics,
      timingBucket: creatorPublicationTimingBucket(publication.instructions.publishDueAt),
      attemptNumber: (publication.currentAttempt?.attemptNumber ?? 0) + 1,
    });
  }

  function reviewPreservedProof() {
    clearProofConflict();
  }


  return (
    <div className="space-y-5">
      {STUDIO_SHELL && <StudioProgress state={workspace.workflow.state} reward={workspace.pendingReward?.status} />}
      <WorkspaceHeader workspace={workspace} nextAction={nextAction} onPrimaryAction={(action) => {

        if (action.workItemId) selectItem(action.workItemId);
        editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }} />

      {workspace.workflow.state === "approved_to_publish" ? (
        <p role="status" className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-acid)] p-4 font-heading font-bold">{t("app.activeMission.route.approvedRewardNeutral")}</p>
      ) : null}

      <FulfillmentCard fulfillment={workspace.fulfillment} isConfirming={confirmReceipt.isPending} onConfirmReceipt={() => confirmReceipt.mutateAsync()} />

      <div className={workspace.workItems.length > 1 ? "grid min-w-0 gap-5 md:grid-cols-[15rem_minmax(0,1fr)] md:items-start" : "min-w-0"}>
        {workspace.workItems.length > 1 && <DeliverableNavigator items={workspace.workItems} selectedId={activeItem.id} onSelect={selectItem} />}
        <div ref={editorRef} className="min-w-0 space-y-5 scroll-mt-24">
          {showRewardExperience && pendingReward ? (
            <>
              {!publicationWorkItemId ? (
                <p className="min-w-0 break-words rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-paper)] p-4 text-sm font-semibold [overflow-wrap:anywhere]">
                  {t("app.activeMission.rewardPending.noPublicationHistory")}
                </p>
              ) : publicationQuery.isLoading ? (
                <div role="status" className="h-44 animate-pulse rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white motion-reduce:animate-none" aria-label={t("app.activeMission.publication.loading")} />
              ) : publicationQuery.isError || !publication ? (
                <div role="alert" className="rounded-[var(--radius)] border-2 border-red-700 bg-red-50 p-4">
                  <p className="font-bold">{t("app.activeMission.publication.loadError")}</p>
                  <button type="button" onClick={() => void publicationQuery.refetch()} className="mt-3 min-h-11 rounded-full border-2 border-[var(--color-ink)] px-4 py-2 font-bold">{t("common.retry")}</button>
                </div>
              ) : (
                <ProofAttemptHistory
                  publication={publication}
                  variant={rewardExperience ?? "reward_pending"}
                  autoFocusVerifiedHeading={false}
                />
              )}
              <VersionTimeline
                versions={activeItem.versions ?? []}
                events={workspace.events.filter((event) => !event.workItemId || event.workItemId === activeItem.id)}
              />
              {pendingReward.status === "settled" ? (
                <RewardSettledCard missionTitle={workspace.mission.title} pendingReward={pendingReward} />
              ) : (
                <RewardPendingCard
                  missionTitle={workspace.mission.title}
                  pendingReward={pendingReward}
                  supportHref={`/contact?topic=reward-pending&submission=${encodeURIComponent(submissionId)}`}
                />
              )}
            </>
          ) : publicationWorkItemId ? (
            publicationQuery.isLoading ? (
              <div role="status" className="h-44 animate-pulse rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white" aria-label={t("app.activeMission.publication.loading")} />
            ) : publicationQuery.isError || !publication ? (
              <div role="alert" className="rounded-[var(--radius)] border-2 border-red-700 bg-red-50 p-4">
                <p className="font-bold">{t("app.activeMission.publication.loadError")}</p>
                <button type="button" onClick={() => void publicationQuery.refetch()} className="mt-3 min-h-11 rounded-full border-2 border-[var(--color-ink)] px-4 py-2 font-bold">{t("common.retry")}</button>
              </div>
            ) : (
              <>
                <PublicationInstructions publication={publication} />
                <MissionPublishEntryHost submissionId={submissionId} item={activeItem} publication={publication} onReturnToProof={()=>proofTargetRef.current?.focus()}/>
                {publication.state === "proof_submitted" || publication.state === "proof_under_review" ? (
                  <p role="status" className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-paper)] p-4 font-semibold">
                    {t("app.activeMission.publication.reviewing")}
                  </p>
                ) : null}
                {proofConflict ? (
                  <section role="alert" className="rounded-[var(--radius)] border-2 border-amber-800 bg-amber-50 p-5">
                    <h2 className="font-heading text-xl font-bold text-amber-950">{t("app.activeMission.publication.recovery.changedTitle")}</h2>
                    <p className="mt-2 text-sm text-amber-950">
                      {t("app.activeMission.publication.recovery.changedBody")}
                    </p>
                    <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="font-bold">{t("app.activeMission.publication.recovery.currentState")}</dt>
                        <dd>{t(PUBLICATION_STATE_LABEL_KEYS[
                          proofConflict.currentPublication.state as keyof typeof PUBLICATION_STATE_LABEL_KEYS
                        ])}</dd>
                      </div>
                      <div>
                        <dt className="font-bold">{t("app.activeMission.publication.recovery.primaryUrl")}</dt>
                        <dd className="break-all">{proofConflict.localProof.primaryUrl}</dd>
                      </div>
                    </dl>
                    <p className="mt-4 text-sm font-semibold">
                      {t("app.activeMission.publication.recovery.selectionPreserved")}
                    </p>
                    {failedProofRetry === proofConflict.localProof ? (
                      <p className="mt-4 text-sm font-semibold text-red-800">{t("app.activeMission.proofForm.error.submitFailed")}</p>
                    ) : null}
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                      {canRetryPreservedProof ? (
                        <button type="button" disabled={proofSubmit.isPending} onClick={() => void retryPreservedProof()} className="min-h-11 rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-4 py-2 font-bold disabled:opacity-50">
                          {t("app.activeMission.publication.recovery.retryPreserved")}
                        </button>
                      ) : null}
                      <button type="button" onClick={reviewPreservedProof} className="min-h-11 rounded-full border-2 border-[var(--color-ink)] bg-white px-4 py-2 font-bold">
                        {canRetryPreservedProof
                          ? t("app.activeMission.publication.recovery.reviewSubmission")
                          : t("app.activeMission.publication.recovery.dismiss")}
                      </button>
                    </div>
                  </section>
                ) : null}
                {showPublicationForm ? (
                  <div ref={proofTargetRef} tabIndex={-1} aria-label={t("app.activeMission.publication.status.ready")}>
                  <ProofSubmissionForm
                    key={publication.workItemId}
                    publication={publication}
                    evidenceAssets={proofEvidence}
                    isSubmitting={proofSubmit.isPending || Boolean(proofConflict)}
                    onUploadFile={uploadProofEvidence}
                    onStart={trackProofFormStart}
                    onSubmit={async (value) => {
                      const result = await proofSubmit.mutateAsync({
                        workItemId: publication.workItemId,
                        expectedState: publication.state,
                        expectedRevision: publication.revision,
                        idempotencyKey: crypto.randomUUID(),
                        ...value,
                      });
                      trackSuccessfulProofOutcome(result.attempt, publication.platform);
                      return result;
                    }}
                  />
                  </div>
                ) : null}
                <ProofAttemptHistory publication={publication} />
              </>
            )
          ) : (
            <>
              <DraftEditor
                key={activeItem.id}
                item={activeItem}
                assistContext={{ missionId: workspace.mission.id, workflowId: workspace.workflow.id, workItemId: activeItem.id, versionId: activeItem.currentSubmittedVersionId ?? undefined, mode: "explain_brief" }}
                requiredChanges={activeItem.requiredChanges ?? []}
                revisionDeadline={activeItem.revisionDeadline ?? null}
                existingAssetCount={(activeItem.draftAssets ?? []).length}
                conflict={saveDraft.conflict?.workItemId === activeItem.id ? saveDraft.conflict : null}
                onSave={(input) => saveDraft.mutateAsync(input)}
                onSubmit={(input) => submitItem.mutateAsync(input)}
                onReconcileSubmit={() => workspaceQuery.refetch()}
                onUploadFile={uploadFile}
              />
              <VersionTimeline versions={activeItem.versions ?? []} events={workspace.events.filter((event) => !event.workItemId || event.workItemId === activeItem.id)} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkspaceProblem({ title, body, alert = false, children }: { title: string; body: string; alert?: boolean; children?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div role={alert ? "alert" : undefined} className="mx-auto flex min-h-[50vh] w-full max-w-lg flex-col items-start justify-center gap-4 p-6">
      <h1 className="font-heading text-2xl font-bold">{title}</h1>
      <p className="text-sm text-[var(--color-soft-ink)]">{body}</p>
      {children}
      <Link to="/creator/my-work" className="min-h-11 py-2 font-bold underline">{t("app.activeMission.route.back")}</Link>
    </div>
  );
}
