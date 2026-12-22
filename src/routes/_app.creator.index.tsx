import { useEffect, useMemo, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Gift, Receipt, Sparkles, Target } from "lucide-react";
import { ActivationProgressCard } from "@/components/ActivationProgressCard";
import { CreatorWorkHome } from "@/components/CreatorWorkHome";
import { EarningsSummaryCard } from "@/components/EarningsSummaryCard";
import { LangToggle } from "@/components/LangToggle";
import { MissionCard, missionCardDecisionProps } from "@/components/MissionCard";
import { NewsCard } from "@/components/news/NewsCard";
import { PointsBalanceCard } from "@/components/PointsBalanceCard";
import { trackActivationEvent } from "@/lib/activationAnalytics";
import { contentKeys, fetchNews } from "@/lib/content";
import { useI18n } from "@/lib/i18n";
import { LEVELS, levelIndex } from "@/lib/levels";
import { useBalance } from "@/lib/queries/kocmax";
import { useCreatorActivation } from "@/lib/useCreatorActivation";
import { useRealtimeBalance } from "@/lib/useRealtimeBalance";
import { STUDIO_SHELL, STUDIO_THREADS } from "@/lib/features";
import { StudioHome } from "@/components/studio/StudioHome";
import { StudioWorkspace } from "@/components/studio/StudioWorkspace";

const studioId = (value: unknown) => typeof value === "string" && /^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(value) ? value : undefined;
export const Route = createFileRoute("/_app/creator/")({
  validateSearch: (search): { c?: string; brand?: string; resume?: "chat" | "brief" } => ({
    c: studioId(search.c), brand: studioId(search.brand),
    resume: search.resume === "chat" || search.resume === "brief" ? search.resume : undefined,
  }),
  component: STUDIO_THREADS ? Conversation : STUDIO_SHELL ? StudioHome : Home,
});

function Conversation() {
  const { c, brand, resume } = Route.useSearch();
  return <StudioWorkspace threadId={c} newBrandId={brand} resumePane={resume}/>;
}

function Home() {
  const activation = useCreatorActivation();
  const me = activation.me.data;
  const balance = useBalance();
  useRealtimeBalance(me?.id);
  const { t, lang } = useI18n();
  const news = useQuery({
    queryKey: contentKeys.news({ kind: "announcement", lang }),
    queryFn: () => fetchNews({ kind: "announcement", lang }),
  });

  const unlockedRecommendations = useMemo(
    () =>
      (activation.recommendations.data ?? []).filter(
        (mission) => !mission.locked,
      ),
    [activation.recommendations.data],
  );
  const effectiveLevel = me?.effective_level ?? me?.level;
  const dashboardViewed = useRef(false);
  const recommendationViews = useRef(new Set<string>());

  useEffect(() => {
    if (activation.me.loading || dashboardViewed.current) return;
    dashboardViewed.current = true;
    trackActivationEvent("dashboard_viewed", {
      locale: lang,
      ...(effectiveLevel ? { creatorLevel: effectiveLevel } : {}),
    });
  }, [activation.me.loading, effectiveLevel, lang]);

  useEffect(() => {
    if (activation.recommendations.loading || activation.recommendations.error) return;
    for (const mission of unlockedRecommendations) {
      const key = mission.id;
      if (recommendationViews.current.has(key)) continue;
      recommendationViews.current.add(key);
      trackActivationEvent("mission_recommendation_viewed", {
        locale: lang,
        missionId: mission.id,
        missionType: mission.mission_type,
      });
    }
  }, [activation.recommendations.error, activation.recommendations.loading, lang, unlockedRecommendations]);

  const quickLinks = [
    { to: "/creator/missions", labelKey: "app.home.quickMission" as const, icon: Target },
    { to: "/creator/rewards", labelKey: "app.home.quickRedemption" as const, icon: Gift },
    { to: "/creator/wallet", labelKey: "app.home.quickWalletHistory" as const, icon: Receipt },
    { to: "/creator/explore", labelKey: "app.home.quickExplore" as const, icon: CalendarCheck },
  ];

  return (
    <div className="mx-auto w-full max-w-lg space-y-6 p-4 lg:max-w-5xl">
      <header className="space-y-4">
        <div className="flex items-center justify-end gap-2">
          <LangToggle className="lg:hidden" />
          {effectiveLevel ? (
            <Link
              to="/creator/passport"
              aria-label={t("app.home.passportAriaLabel")}
              className="rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-3 py-1 font-mono text-xs font-bold"
            >
              {(() => {
                const level = LEVELS[levelIndex(effectiveLevel)];
                return <><level.icon aria-hidden className="inline h-4 w-4" /> {t(level.labelKey)}</>;
              })()}
            </Link>
          ) : null}
          <Link
            to="/creator/profile"
            aria-label={t("app.home.profileAriaLabel")}
            className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--color-ink)] bg-white font-heading font-bold shadow-[2px_2px_0_0_var(--color-ink)]"
          >
            {me?.avatar_url ? (
              <img src={me.avatar_url} alt="" className="h-full w-full object-cover" />
            ) : (
              (me?.display_name?.[0] ?? "?").toUpperCase()
            )}
          </Link>
        </div>
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em]">
            ADFOCATE · KOCMAX
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold">
            {t("app.home.welcomeBack", {
              name: me?.display_name || t("app.home.profileAriaLabel"),
            })}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-soft-ink)]">
            {t("app.home.welcomeCompactBody")}
          </p>
        </div>
      </header>

      <div className="min-h-72 space-y-6">
      <CreatorWorkHome
        missions={activation.activeMissions}
        fallbackAction={activation.snapshot.nextAction}
        onView={(action) => trackActivationEvent("activation_action_viewed", { locale: lang, actionKind: action.kind })}
        onAction={(action) =>
          trackActivationEvent("activation_action_clicked", {
            locale: lang,
            actionKind: action.kind,
          })
        }
      />
      </div>

      <div className="grid min-h-64 gap-6 lg:grid-cols-2">
        <EarningsSummaryCard
          earnings={activation.earnings.data}
          locale={lang}
          isLoading={activation.earnings.loading}
          isError={Boolean(activation.earnings.error)}
          onRetry={() => void activation.earnings.refetch()}
        />
        <div>
          {balance.isError ? (
            <p className="mb-2 text-sm text-[var(--color-magenta)]" role="alert">
              {t("common.balanceError")}
            </p>
          ) : null}
          <PointsBalanceCard
            balance={balance.data?.balance ?? 0}
            availableTo={balance.data?.available_to}
            loading={balance.isLoading || (balance.isError && !balance.data)}
          />
        </div>
      </div>

      <section className="space-y-3" aria-labelledby="suitable-missions-heading">
        <h2 id="suitable-missions-heading" className="font-heading text-lg font-bold">
          {t("app.home.suitableMissions")}
        </h2>
        {activation.recommendations.loading ? (
          <p role="status" className="text-sm text-[var(--color-soft-ink)]">
            {t("app.home.recommendationsLoading")}
          </p>
        ) : activation.recommendations.error ? (
          <div role="alert" className="text-sm">
            <p>{t("app.home.recommendationsError")}</p>
            <button
              type="button"
              onClick={() => void activation.recommendations.refetch()}
              className="mt-3 min-h-11 rounded-full border-2 border-[var(--color-ink)] px-4 py-2 font-bold"
            >
              {t("app.home.recommendationsRetry")}
            </button>
          </div>
        ) : unlockedRecommendations.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {unlockedRecommendations.map((mission) => (
              <Link
                key={mission.id}
                to="/creator/missions/$missionSlug"
                params={{ missionSlug: mission.slug }}
                className="block rounded-[var(--radius)] no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <MissionCard
                  {...missionCardDecisionProps(mission, me)}
                  title={mission.title}
                  category={mission.category ?? undefined}
                  points={mission.points_reward}
                  cashReward={mission.cash_reward}
                  deadline={mission.deadline}
                  matchRationale={mission.rationale}
                  matchScore={mission.fit_score}
                  status={t("app.home.recommendationUnlocked")}
                />
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--color-soft-ink)]">
            {t("app.home.recommendationsEmpty")}
          </p>
        )}
      </section>

      {activation.readiness.loading ? (
        <section className="pastel-card rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-5">
          <h2 className="font-heading text-lg font-bold">
            {t("app.activation.progress.heading")}
          </h2>
          <p role="status" className="mt-3 text-sm text-[var(--color-soft-ink)]">
            {t("app.home.readinessLoading")}
          </p>
        </section>
      ) : activation.readiness.error ? (
        <section className="pastel-card rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-5">
          <h2 className="font-heading text-lg font-bold">
            {t("app.activation.progress.heading")}
          </h2>
          <div role="alert" className="mt-3 text-sm">
            <p>{t("app.home.readinessError")}</p>
            <button
              type="button"
              onClick={() => void activation.readiness.refetch()}
              className="mt-3 min-h-11 rounded-full border-2 border-[var(--color-ink)] px-4 py-2 font-bold"
            >
              {t("app.home.readinessRetry")}
            </button>
          </div>
        </section>
      ) : (
        <ActivationProgressCard snapshot={activation.snapshot} />
      )}

      {news.data?.items.length ? (
        <section className="space-y-2">
          <h2 className="font-heading font-bold">{t("app.home.newsHeading")}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {news.data.items.slice(0, 2).map((item) => (
              <NewsCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      <nav className="grid grid-cols-2 gap-3" aria-label={t("app.home.quickMission")}>
        {quickLinks.map((item) => {
          const Icon = item.icon;
          const label = t(item.labelKey);
          return (
            <Link
              key={item.labelKey}
              to={item.to}
              aria-label={label}
              className="pastel-card flex items-center gap-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4 font-heading font-semibold"
            >
              <Icon size={20} aria-hidden="true" /> {label}
            </Link>
          );
        })}
      </nav>

      <Link
        to="/creator/match"
        aria-label={t("app.home.matchAriaLabel")}
        className="flex items-center justify-center gap-2 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-magenta)] p-4 font-heading text-lg font-bold text-white shadow-[4px_4px_0_0_var(--color-ink)]"
      >
        <Sparkles size={20} aria-hidden="true" /> {t("app.home.matchCta")}
      </Link>
    </div>
  );
}
