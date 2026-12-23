import { createFileRoute, useParams } from "@tanstack/react-router";
import { PublicPassportView } from "@/components/PublicPassportView";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { usePublicPassport } from "@/lib/queries/kocmax";

export const Route = createFileRoute("/passport/$token")({ component: PublicPassportRoute });

function PublicPassportRoute() {
  const { token } = useParams({ from: "/passport/$token" });
  const { t } = useI18n();
  const passport = usePublicPassport(token);

  if (passport.isLoading) {
    return (
      <div className="mx-auto w-full max-w-lg p-4 lg:max-w-5xl">
        <p className="text-sm text-[var(--color-soft-ink)]">{t("common.loading")}</p>
      </div>
    );
  }

  if (passport.isError || !passport.data) {
    const missing = passport.error instanceof ApiError && passport.error.status === 404;
    return (
      <div className="mx-auto w-full max-w-lg p-4 lg:max-w-5xl">
        <p role="alert" className="text-sm text-[var(--color-magenta)]">{t(missing ? "app.passport.unavailable" : "common.loadFailed")}</p>
        {!missing && <button type="button" onClick={() => void passport.refetch()} className="text-sm underline">{t("common.retry")}</button>}
      </div>
    );
  }

  return <PublicPassportView passport={passport.data} />;
}
