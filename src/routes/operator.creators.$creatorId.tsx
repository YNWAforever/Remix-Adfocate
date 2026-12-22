import { useRef } from "react";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, NotebookPen, ShieldCheck, UserRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import {
  RiskBadge,
  ReviewBadge,
  ShortlistBadge,
  SocialSyncBadge,
} from "@/components/operator/OperatorBadges";
import { CreatorCaseProofPanel } from "@/components/operator/CreatorCaseProofPanel";
import { ReviewActionPanel } from "@/components/operator/ReviewActionPanel";
import {
  AdminAuthError,
  fetchCreatorDetail,
  fetchCreatorPublicationProofs,
  postCreatorNote,
  type AdminNoteCategory,
} from "@/lib/admin";
import { useI18n } from "@/lib/i18n";
import { AUDIT_EVENT_LABELS, PARTICIPATION_STATUS_LABELS, SCORE_LABELS, SOCIAL_LABELS, useAdminText } from "@/lib/adminLabels";
import { creatorQueueUrl, parseCreatorQueueSearch, safeCreatorQueueReturn } from "@/lib/creatorQueueSearch";
import { useAdminWorkspace } from "@/components/admin/AdminWorkspaceContext";

export const Route = createFileRoute("/operator/creators/$creatorId")({
  component: OperatorCreatorDetailRoute,
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({ returnTo: safeCreatorQueueReturn(search.returnTo) }),
});

const numberFormatter = new Intl.NumberFormat("en-US");

function formatCount(value: number | null | undefined, suffix: string) {
  if (typeof value !== "number") {
    return null;
  }
  return `${numberFormatter.format(value)} ${suffix}`;
}

function formatPercent(value: number | null | undefined) {
  if (typeof value !== "number") {
    return null;
  }
  return `${value.toFixed(1)}%`;
}

function formatDateTime(value: string | null | undefined, lang: string = "en") {
  if (!value) {
    return lang === "en" ? "No record" : "未有紀錄";
  }
  return new Date(value).toLocaleString(lang === "en" ? "en-US" : "zh-HK", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function maybeRecord(value: unknown) {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return null;
}

function OperatorCreatorDetailRoute() {
  const { creatorId } = Route.useParams();
  const { workspace } = useAdminWorkspace();
  return <OperatorCreatorDetail key={`${workspace}:${creatorId}`} creatorId={creatorId} workspace={workspace} />;
}

function OperatorCreatorDetail({ creatorId, workspace }: { creatorId: string; workspace: string }) {
  const { t } = useI18n();
  const { tx, label, lang } = useAdminText();
  const fmtDate = (value: string | null | undefined) => formatDateTime(value, lang);
  const returnTo = safeCreatorQueueReturn(Route.useSearch().returnTo);
  const queueSearch = parseCreatorQueueSearch(Object.fromEntries(new URL(returnTo, window.location.origin).searchParams));
  queueSearch.ws = workspace;
  const queryClient = useQueryClient();
  const { authed, reportAuthError } = useAdminAuth();
  const [noteBody, setNoteBody] = useState("");
  const noteRequest = useRef<{ id: string; revision: number; category: AdminNoteCategory; body: string } | null>(null);
  const noteRevision = useRef<number | null>(null);

  const detail = useQuery({
    queryKey: ["admin-creator-detail", creatorId, workspace],
    enabled: authed,
    retry: false,
    queryFn: () => fetchCreatorDetail(creatorId, workspace),
  });

  // Separate query so a proof-source outage never blocks the case file itself; the
  // route already degrades panel-by-panel via the enrichment envelope.
  const proofs = useQuery({
    queryKey: ["admin-creator-proofs", creatorId, workspace],
    enabled: authed,
    retry: false,
    queryFn: () => fetchCreatorPublicationProofs(creatorId, workspace),
  });

  const visibleDetail = useCanShowPreviousData(detail, ["admin-creator-detail", creatorId, workspace]) ? detail.data : undefined;
  const visibleProofs = useCanShowPreviousData(proofs, ["admin-creator-proofs", creatorId, workspace]) ? proofs.data : undefined;
  const noteMutation = useMutation({
    mutationFn: (body: { category: AdminNoteCategory; body: string }) => {
      noteRequest.current ??= { id: crypto.randomUUID(), revision: noteRevision.current ?? visibleDetail?.review.revision ?? 0, ...body };
      const pending = noteRequest.current;
      return postCreatorNote(creatorId, { category: pending.category, body: pending.body, requestId: pending.id, expectedRevision: pending.revision }, workspace);
    },
    onSuccess: async () => {
      setNoteBody(""); noteRequest.current = null; noteRevision.current = null; noteComparison.reset();
      await queryClient.invalidateQueries({ queryKey: ["admin-creator-detail", creatorId] });
    },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });

  const noteComparison = useMutation({
    mutationFn: () => fetchCreatorDetail(creatorId, workspace),
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const noteConflict = noteMutation.error && "status" in noteMutation.error && noteMutation.error.status === 409;
  const noteUnknown = Boolean(noteMutation.error && !noteConflict && noteRequest.current);

  const creator = visibleDetail?.creator;
  const detailData = visibleDetail;
  const review = visibleDetail?.review;
  const selectedSocial = visibleDetail?.socialAccounts[0] ?? null;
  const selectedAvatar = detailData?.profileMedia.avatarUrl ?? null;
  const unselectedSocialAvatar = selectedSocial?.external_avatar_url ?? null;

  const scoreEntries = useMemo(() => {
    if (!creator) {
      return [];
    }
    return Object.entries(creator.scores).filter(([, value]) => typeof value === "number") as Array<[string, number]>;
  }, [creator]);

  // Route auth errors through the shared operator context so StaffAuthGate can re-prompt.
  // Must run in an effect (not during render) to avoid updating the parent layout mid-render.
  useEffect(() => {
    if (detail.error instanceof AdminAuthError) reportAuthError(detail.error);
    if (proofs.error instanceof AdminAuthError) reportAuthError(proofs.error);
  }, [detail.error, proofs.error, reportAuthError]);

  // A transport failure is presented as the same "unavailable" state the server sends,
  // so the panel has one degraded path instead of two.
  const proofEnrichment =
    visibleProofs?.proofs ?? (proofs.isError ? ({ status: "unavailable", reason: "source_error" } as const) : undefined);

  return (
    <>
      <div className="mx-auto max-w-6xl space-y-4 p-4">
        <RequestFeedback error={noteMutation.error} />
        {noteConflict && <div className="space-y-2 text-sm">
          <button type="button" disabled={noteComparison.isPending} onClick={() => { noteComparison.reset(); noteComparison.mutate(); }}>{tx("比較最新備註版本", "Compare latest note revision")}</button>
          <RequestFeedback error={noteComparison.error} />
          {noteComparison.isSuccess && <>
            <p>Latest note revision {noteComparison.data.review.revision ?? 0}</p>
            <p>{noteComparison.data.review.summary}</p>
            <ul>{noteComparison.data.notes.map(row => <li key={row.id}>{row.body}</li>)}</ul>
            <button type="button" onClick={() => {
              noteRevision.current = noteComparison.data.review.revision ?? 0;
              noteRequest.current = null;
              noteMutation.reset(); noteComparison.reset();
            }}>{tx("以最新版本為基礎繼續", "Keep note on latest revision")}</button>
          </>}
        </div>}
        {noteUnknown && <button type="button" disabled={noteMutation.isPending} onClick={() => {
          if (noteRequest.current) noteMutation.mutate({ category: noteRequest.current.category, body: noteRequest.current.body });
        }}>{tx("重試同一備註要求", "Retry same note request")}</button>}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold">{t("app.operator.creatorDetailHeading")}</h1>
              {review ? <ReviewBadge status={review.status} /> : null}
              {review ? <RiskBadge risk={review.riskLevel} /> : null}
            </div>
            <p className="text-sm text-[var(--color-soft-ink)]">{t("app.operator.creatorDetailSubtitle")}</p>
          </div>
          <Link
            to="/admin/creators"
            search={parseCreatorQueueSearch(Object.fromEntries(new URL(creatorQueueUrl(queueSearch), window.location.origin).searchParams))}
            className="inline-flex h-9 items-center gap-2 rounded-full border-2 border-[var(--color-ink)] bg-white px-3 text-sm font-heading font-bold"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("app.operator.creatorDetailBack")}
          </Link>
        </div>

        {detail.isLoading ? <p role="status" className="text-sm">{t("common.loading")}</p> : null}
        {detail.error && !(detail.error instanceof AdminAuthError)
          ? <RequestFeedback error={detail.error} retry={() => void detail.refetch()} stale={Boolean(visibleDetail)} /> : null}

        {creator && review && detailData ? (
          <>
            <section className="grid gap-4 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
              <div className="space-y-4">
                <div className="flex min-w-0 gap-4">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)]">
                    {selectedAvatar ? (
                      <img src={selectedAvatar} alt={tx("已選的頭像", "Selected profile avatar")} className="h-full w-full object-cover" />
                    ) : (
                      <UserRound className="h-8 w-8" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate font-heading text-2xl font-bold">{creator.display_name ?? tx("未知創作者", "Unknown creator")}</h2>
                      <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
                        {creator.level}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--color-soft-ink)]">
                      {creator.categories.join(", ") || tx("未設定類別", "No categories")}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <SocialSyncBadge label={detailData.social.label} />
                      <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
                        {label(SOCIAL_LABELS, detailData.social.ownershipLabel)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--color-soft-ink)]">
                      {tx("最近審核：", "Last reviewed: ")}{fmtDate(review.lastReviewedAt)}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  {[
                    formatCount(detailData.social.followerCount, tx("追蹤者", "followers")),
                    formatPercent(detailData.social.engagementRate),
                    formatCount(selectedSocial?.avg_likes ?? null, tx("平均讚好", "avg likes")),
                    formatCount(selectedSocial?.avg_comments ?? null, tx("平均留言", "avg comments")),
                    formatCount(selectedSocial?.freshness_score ?? null, tx("資料新鮮度", "freshness")),
                  ]
                    .filter((value): value is string => !!value)
                    .map((value) => (
                      <div
                        key={value}
                        className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-sky)] px-3 py-2 text-sm font-bold"
                      >
                        {value}
                      </div>
                    ))}
                </div>

                <div className="space-y-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4" />
                    <h3 className="font-heading font-bold">{tx("信任與護照分數", "Trust and passport scores")}</h3>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {scoreEntries.length > 0 ? (
                      scoreEntries.map(([key, value]) => (
                        <div key={key} className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2 text-sm">
                          <p className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">{label(SCORE_LABELS, key)}</p>
                          <p className="font-heading text-lg font-bold">{numberFormatter.format(value)}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--color-soft-ink)]">{tx("暫無信任分數", "No trust scores")}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-sky)] p-3">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4" />
                  <h3 className="font-heading font-bold">{tx("社交帳戶預覽", "Social preview")}</h3>
                </div>
                {selectedSocial ? (
                  <div className="space-y-2">
                    {unselectedSocialAvatar ? (
                      <div className="space-y-2 rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] bg-white px-3 py-2">
                        <p className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">
                          Unselected social-source avatar
                        </p>
                        <div className="flex items-center gap-3">
                          <img
                            src={unselectedSocialAvatar}
                            alt={`Unselected social avatar from ${selectedSocial.platform}`}
                            className="h-12 w-12 rounded-full border-2 border-[var(--color-ink)] object-cover"
                          />
                          <p className="text-sm text-[var(--color-soft-ink)]">
                            Review separately from the selected profile avatar.
                          </p>
                        </div>
                      </div>
                    ) : null}
                    <p className="font-bold">{selectedSocial.platform}</p>
                    <p className="text-sm text-[var(--color-soft-ink)]">{selectedSocial.handle ?? tx("未有帳戶名稱", "No handle")}</p>
                    <p className="text-sm">{selectedSocial.bio ?? tx("未同步簡介", "No bio synced")}</p>
                    <p className="text-xs text-[var(--color-soft-ink)]">
                      {tx("API 同步於", "API synced")} {fmtDate(selectedSocial.api_synced_at)}
                    </p>
                    {selectedSocial.content_themes?.length ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedSocial.content_themes.map((theme) => (
                          <span
                            key={theme}
                            className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold"
                          >
                            {theme}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有已同步的社交帳戶", "No synced social account")}</p>
                )}
              </div>
            </section>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
              <div className="space-y-4">
                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("審核狀態", "Review status")}</h3>
                  <div className="flex flex-wrap gap-2">
                    <ReviewBadge status={review.status} />
                    <RiskBadge risk={review.riskLevel} />
                  </div>
                  <p className="text-sm">{review.summary?.trim() ? review.summary : tx("暫未有審核摘要。", "No review summary yet.")}</p>
                  <dl className="grid gap-2 text-sm sm:grid-cols-3">
                    <div className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2">
                      <dt className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">{tx("審核人", "Reviewed by")}</dt>
                      <dd className="mt-1">{review.reviewedBy ?? tx("未記錄審核人", "No reviewer recorded")}</dd>
                    </div>
                    <div className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2">
                      <dt className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">{tx("最近審核", "Last reviewed")}</dt>
                      <dd className="mt-1">{fmtDate(review.lastReviewedAt)}</dd>
                    </div>
                    <div className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2">
                      <dt className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">{tx("更新時間", "Updated")}</dt>
                      <dd className="mt-1">{fmtDate(review.updatedAt)}</dd>
                    </div>
                  </dl>
                </section>

                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("個人檔案媒體", "Profile media")}</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-2 py-0.5 text-xs font-bold">
                      {tx(`完成度 ${detailData.profileMedia.completeness.score}%`, `${detailData.profileMedia.completeness.score}% complete`)}
                    </span>
                    <span className="text-sm text-[var(--color-soft-ink)]">
                      {tx(`${detailData.profileMedia.portfolioLinks.length} 個作品集連結`, `${detailData.profileMedia.portfolioLinks.length} portfolio links`)}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {detailData.profileMedia.portfolioLinks.length > 0 ? (
                      detailData.profileMedia.portfolioLinks.map((item) => (
                        <a
                          key={item.id}
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2 text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold">{item.title}</span>
                            <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
                              {item.platformType}
                            </span>
                            {item.publicHighlight ? (
                              <span className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-sky)] px-2 py-0.5 text-xs font-bold">
                                {tx("公開精選", "Public highlight")}
                              </span>
                            ) : null}
                          </div>
                          {item.caption ? <p className="mt-2 text-[var(--color-soft-ink)]">{item.caption}</p> : null}
                        </a>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有作品集連結", "No portfolio links")}</p>
                    )}
                  </div>
                </section>

                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("任務紀錄", "Mission history")}</h3>
                  <div className="space-y-2">
                    {detailData.missionHistory.length > 0 ? (
                      detailData.missionHistory.map((entry, index) => (
                        <div
                          key={readString(entry, "id") ?? `mission-${index}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2 text-sm"
                        >
                          <span>{readString(maybeRecord(entry.missions) ?? {}, "title") ?? tx("未命名任務", "Untitled mission")}</span>
                          <span className="font-bold text-[var(--color-soft-ink)]">{label(PARTICIPATION_STATUS_LABELS, readString(entry, "status") ?? "unknown")}</span>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有任務紀錄", "No mission history")}</p>
                    )}
                  </div>
                </section>

                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <div className="flex items-center gap-2">
                    <NotebookPen className="h-4 w-4" />
                    <h3 className="font-heading font-bold">{tx("內部備註", "Internal notes")}</h3>
                  </div>
                  <div className="space-y-2">
                    {detailData.notes.map((item) => (
                      <div key={item.id} className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase text-[var(--color-soft-ink)]">{item.category}</span>
                          <span className="text-xs text-[var(--color-soft-ink)]">{fmtDate(item.created_at)}</span>
                        </div>
                        <p className="mt-2 text-sm">{item.body}</p>
                      </div>
                    ))}
                    {detailData.notes.length === 0 ? <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有內部備註", "No internal notes")}</p> : null}
                  </div>
                  <div className="space-y-2">
                    <textarea
                      aria-label={tx("新內部備註", "New internal note")}
                      disabled={noteMutation.isPending || noteUnknown}
                      value={noteBody}
                      onChange={(event) => setNoteBody(event.target.value)}
                      rows={4}
                      className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-3 text-sm outline-none"
                    />
                    <button
                      type="button"
                      aria-label={tx("儲存內部備註", "Save internal note")}
                      disabled={noteMutation.isPending || Boolean(noteConflict) || noteUnknown || noteBody.trim().length === 0}
                      onClick={() => noteMutation.mutate({ category: "other", body: noteBody.trim() })}
                      className="inline-flex h-10 items-center justify-center rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-4 text-sm font-heading font-bold disabled:opacity-50"
                    >
                      {tx("儲存備註", "Save note")}
                    </button>
                  </div>
                </section>
              </div>

              <div className="space-y-4">
                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("審核操作", "Review action")}</h3>
                  <ReviewActionPanel
                    workspace={workspace}
                    creator={{
                      id: creator.id,
                      displayName: creator.display_name ?? tx("未知創作者", "Unknown creator"),
                      review,
                    }}
                    variant="full"
                    onSuccess={() => queryClient.invalidateQueries({ queryKey: ["admin-creator-detail", creatorId] })}
                  />
                </section>

                <div className="space-y-2">
                  <RequestFeedback error={proofs.error} retry={() => void proofs.refetch()} stale={Boolean(visibleProofs)} />
                  <CreatorCaseProofPanel proofs={proofEnrichment} isLoading={proofs.isLoading} />
                </div>

                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("入選紀錄", "Shortlist memberships")}</h3>
                  <div className="space-y-2">
                    {detailData.shortlists.length > 0 ? (
                      detailData.shortlists.map((item) => (
                        <div key={`${item.mission_id}-${item.status}`} className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold">{item.mission_id}</span>
                            <ShortlistBadge status={item.status} />
                          </div>
                          <p className="mt-2 text-xs text-[var(--color-soft-ink)]">
                            {item.source} · {tx("更新於", "updated")} {fmtDate(item.updated_at)}
                          </p>
                          {item.notes ? <p className="mt-2 text-sm">{item.notes}</p> : null}
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有入選紀錄", "No shortlist memberships")}</p>
                    )}
                  </div>
                </section>

                <section className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
                  <h3 className="font-heading font-bold">{tx("審計時間線", "Audit timeline")}</h3>
                  <div className="space-y-2">
                    {detailData.audit.length > 0 ? (
                      detailData.audit.map((entry, index) => {
                        const eventType = readString(entry, "event_type") ?? "unknown_event";
                        return (
                          <div
                            key={readString(entry, "id") ?? `audit-${index}`}
                            className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-3 py-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-bold" title={eventType}>{label(AUDIT_EVENT_LABELS, eventType)}</span>
                              <span className="text-xs text-[var(--color-soft-ink)]">{fmtDate(readString(entry, "created_at"))}</span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-sm text-[var(--color-soft-ink)]">{tx("未有審計事件", "No audit events")}</p>
                    )}
                  </div>
                </section>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
