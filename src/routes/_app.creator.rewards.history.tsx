import { createFileRoute, Link } from "@tanstack/react-router";
import { useRedemptions } from "@/lib/queries/kocmax";
import { SkeletonCard } from "@/components/SkeletonCard";
import { useI18n } from "@/lib/i18n";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { formatCreatorDate } from "@/lib/creatorFormatting";

export const Route = createFileRoute("/_app/creator/rewards/history")({ component: RedemptionHistory });

function RedemptionHistory() {
  const { t, lang } = useI18n();
  const q = useRedemptions();
  const records = useCanShowPreviousData(q, ["redemptions"]) ? q.data : undefined;
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 p-4 lg:max-w-3xl">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">{t("app.redemption.historyLabel")}</h1>
        <Link to="/creator/rewards" className="text-sm font-bold text-[var(--color-magenta)]">{t("app.redemption.backToRedeem")}</Link>
      </div>
      {q.isLoading && <SkeletonCard className="h-24" />}
      <RequestFeedback error={q.error} summary={t("app.redemption.historyError")} stale={Boolean(records)} retry={() => void q.refetch()} />
      <ul className="space-y-2">
        {records?.map((r) => (
          <li key={r.id} className="pastel-card rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
            <div className="flex items-center justify-between">
              <p className="font-heading font-semibold">{r.redemption_gifts?.name ?? t("app.redemption.rewardFallback")}</p>
              <span className="font-display font-bold text-[var(--color-magenta)]">-{r.points_spent}</span>
            </div>
            <p className="mt-1 font-mono text-sm">{t("app.redemption.codeLabel", { code: r.code ?? "—" })}</p>
            <p className="text-xs text-[var(--color-soft-ink)]">{formatCreatorDate(r.created_at, lang)}</p>
          </li>
        ))}
        {!q.isLoading && !q.isError && records?.length === 0 && (
          <li className="text-sm text-[var(--color-soft-ink)]">{t("app.redemption.historyEmpty")}</li>
        )}
      </ul>
    </div>
  );
}
