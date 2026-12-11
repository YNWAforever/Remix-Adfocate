import type { AdminReviewStatus, AdminRiskLevel, AdminShortlistStatus } from "@/lib/admin";
import { REVIEW_STATUS_LABELS, RISK_LABELS, SHORTLIST_STATUS_LABELS, SOCIAL_LABELS, useAdminText } from "@/lib/adminLabels";

const reviewTone: Record<AdminReviewStatus, string> = {
  approved: "bg-[var(--color-acid)]",
  needs_review: "bg-white",
  flagged: "bg-[var(--color-magenta)] text-white",
};

const riskTone: Record<AdminRiskLevel, string> = {
  low: "bg-[var(--color-acid)]",
  medium: "bg-[var(--color-sky)]",
  high: "bg-[var(--color-magenta)] text-white",
  unknown: "bg-white",
};

export function ReviewBadge({ status }: { status: AdminReviewStatus }) {
  const { label } = useAdminText();
  return (
    <span className={`rounded-full border-2 border-[var(--color-ink)] px-2 py-0.5 text-xs font-bold ${reviewTone[status]}`}>
      {label(REVIEW_STATUS_LABELS, status)}
    </span>
  );
}

export function RiskBadge({ risk }: { risk: AdminRiskLevel }) {
  const { tx, label } = useAdminText();
  return (
    <span className={`rounded-full border-2 border-[var(--color-ink)] px-2 py-0.5 text-xs font-bold ${riskTone[risk]}`}>
      {tx("風險：", "Risk: ")}{label(RISK_LABELS, risk)}
    </span>
  );
}

export function SocialSyncBadge({ label }: { label: "API-synced" | "Not synced" }) {
  const { label: text } = useAdminText();
  return (
    <span className="rounded-full border-2 border-[var(--color-ink)] bg-white px-2 py-0.5 text-xs font-bold">
      {text(SOCIAL_LABELS, label)}
    </span>
  );
}

export function ShortlistBadge({ status }: { status: AdminShortlistStatus }) {
  const { label } = useAdminText();
  return (
    <span className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-sky)] px-2 py-0.5 text-xs font-bold">
      {label(SHORTLIST_STATUS_LABELS, status)}
    </span>
  );
}
