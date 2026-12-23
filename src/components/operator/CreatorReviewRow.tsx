import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Flag, UserRound } from "lucide-react";
import { useStaffAccess } from "@/components/admin/StaffAccessContext";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { ReviewActionPanel } from "@/components/operator/ReviewActionPanel";
import {
  RiskBadge,
  ReviewBadge,
  ShortlistBadge,
  SocialSyncBadge,
} from "@/components/operator/OperatorBadges";
import { SCORE_LABELS, SOCIAL_LABELS, useAdminText } from "@/lib/adminLabels";
import {
  AdminAuthError,
  postMissionShortlist,
  type AdminCreatorReviewRow,
} from "@/lib/admin";

type CreatorReviewRowProps = {
  creator: AdminCreatorReviewRow;
  missionId?: string;
  onShortlistSuccess?: () => void;
};

type Tx = (zh: string, en: string) => string;
const english: Tx = (_zh, en) => en;

export function formatAdminErrorMessage(error: unknown, tx: Tx = english) {
  if (error instanceof Error) {
    if (error.message === "flagged_note_required") {
      return tx("已標記的創作者需要填寫入選備註", "Flagged creators need a shortlist note");
    }
    if (error.message === "flagged_invite_blocked") {
      return tx("已標記的創作者不能獲邀", "Flagged creators cannot be invited");
    }
    return error.message;
  }
  return tx("發生錯誤，請重試", "Something went wrong");
}

function formatTrustSummary(scores: AdminCreatorReviewRow["scores"], tx: Tx) {
  const entries = Object.entries(scores).filter(([, value]) => typeof value === "number") as Array<[string, number]>;
  if (entries.length === 0) {
    return tx("暫無信任分數", "No trust scores");
  }
  const average = Math.round(entries.reduce((sum, [, value]) => sum + value, 0) / entries.length);
  const name = (key: string) => (SCORE_LABELS[key] ? tx(...SCORE_LABELS[key]) : key);
  return `${tx("信任", "Trust")} ${average} · ${entries.map(([key, value]) => `${name(key)} ${value}`).join(" · ")}`;
}

function formatLastActivity(lastActivityAt: string | null, tx: Tx, lang: string) {
  if (!lastActivityAt) {
    return tx("最近沒有活動", "No recent activity");
  }
  return new Date(lastActivityAt).toLocaleDateString(lang === "en" ? "en-US" : "zh-HK", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function CreatorReviewRow({ creator, missionId, onShortlistSuccess }: CreatorReviewRowProps) {
  const access=useStaffAccess(),canReview=!access||access.can("creator.review");
  const { reportAuthError } = useAdminAuth();
  const queryClient = useQueryClient();
  const { tx, label, lang } = useAdminText();
  const [showShortlistNote, setShowShortlistNote] = useState(false);
  const [shortlistNote, setShortlistNote] = useState("");
  const [shortlistError, setShortlistError] = useState("");

  useEffect(() => {
    setShowShortlistNote(false);
    setShortlistNote("");
    setShortlistError("");
  }, [creator.id, creator.review.status, missionId]);

  const shortlistMutation = useMutation({
    mutationFn: (notes?: string) => {
      if (!missionId) {
        throw new Error("Missing mission context");
      }
      return postMissionShortlist(missionId, {
        creatorId: creator.id,
        source: "review_queue",
        notes,
      });
    },
    onSuccess: async () => {
      setShowShortlistNote(false);
      setShortlistNote("");
      setShortlistError("");
      await queryClient.invalidateQueries({ queryKey: ["admin-creators-review"] });
      onShortlistSuccess?.();
    },
    onError: (error) => {
      if (error instanceof AdminAuthError) reportAuthError(error);
      setShortlistError(formatAdminErrorMessage(error, tx));
    },
  });

  return (
    <div className="grid min-h-[88px] gap-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(220px,auto)]">
      <div className="flex min-w-0 gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)]">
          {creator.avatarUrl ? (
            <img src={creator.avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <UserRound className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link data-creator-id={creator.id} to="/operator/creators/$creatorId" params={{ creatorId: creator.id }} search={{ returnTo: window.location.pathname + window.location.search }} onClick={() => { sessionStorage.setItem("adfocate-queue-focus", creator.id); sessionStorage.setItem("adfocate-queue-scroll", String(window.scrollY)); }} className="truncate font-heading font-bold underline">
              {creator.displayName}
            </Link>
            <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
              {creator.level}
            </span>
          </div>
          <p className="truncate text-sm text-[var(--color-soft-ink)]">{creator.categories.join(", ") || tx("未設定類別", "No categories")}</p>
          <p className="text-xs text-[var(--color-soft-ink)]">{formatTrustSummary(creator.scores, tx)}</p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <SocialSyncBadge label={creator.social.label} />
          <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
            {label(SOCIAL_LABELS, creator.social.ownershipLabel)}
          </span>
        </div>
        <p className="text-xs text-[var(--color-soft-ink)]">
          {creator.social.platforms.join(", ") || tx("未連結平台", "No platforms")} · {creator.social.followerCount?.toLocaleString() ?? "0"}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <ReviewBadge status={creator.review.status} />
          <RiskBadge risk={creator.review.riskLevel} />
          {creator.shortlist ? <ShortlistBadge status={creator.shortlist.status} /> : null}
        </div>
        <p className="text-xs text-[var(--color-soft-ink)]">{tx("最近活動：", "Last activity: ")}{formatLastActivity(creator.lastActivityAt, tx, lang)}</p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {missionId && canReview ? (
            <button
              type="button"
              aria-label={tx(`將 ${creator.displayName} 加入入選名單`, `Shortlist ${creator.displayName}`)}
              disabled={shortlistMutation.isPending}
              onClick={() => {
                setShortlistError("");
                if (creator.review.status === "flagged") {
                  setShowShortlistNote(true);
                  return;
                }
                shortlistMutation.mutate(undefined);
              }}
              className="inline-flex h-9 items-center gap-2 rounded-full border-2 border-[var(--color-ink)] bg-white px-3 text-sm font-heading font-bold disabled:opacity-50"
            >
              <Flag className="h-4 w-4" />
              {tx("加入入選", "Shortlist")}
            </button>
          ) : null}
          <ReviewActionPanel creator={creator} />
        </div>

        {missionId && showShortlistNote && canReview ? (
          <div className="space-y-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-sky)] p-2">
            <label className="block space-y-1 text-xs font-bold text-[var(--color-soft-ink)]">
              <span>{tx("入選備註", "Shortlist note")}</span>
              <textarea
                aria-label={tx(`${creator.displayName} 的入選備註`, `Shortlist note for ${creator.displayName}`)}
                value={shortlistNote}
                onChange={(event) => {
                  setShortlistNote(event.target.value);
                  setShortlistError("");
                }}
                rows={2}
                className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-2 text-sm outline-none"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowShortlistNote(false);
                  setShortlistError("");
                }}
                className="inline-flex h-9 items-center rounded-full border-2 border-[var(--color-ink)] bg-white px-3 text-sm font-heading font-bold"
              >
                {tx("取消", "Cancel")}
              </button>
              <button
                type="button"
                aria-label={tx(`儲存 ${creator.displayName} 的入選`, `Save shortlist ${creator.displayName}`)}
                disabled={shortlistMutation.isPending}
                onClick={() => shortlistMutation.mutate(shortlistNote.trim() || undefined)}
                className="inline-flex h-9 items-center rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-3 text-sm font-heading font-bold disabled:opacity-50"
              >
                {tx("儲存入選", "Save shortlist")}
              </button>
            </div>
          </div>
        ) : null}

        {shortlistError ? <p className="text-sm font-medium text-[var(--color-magenta)]">{shortlistError}</p> : null}
      </div>
    </div>
  );
}
