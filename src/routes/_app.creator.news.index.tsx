import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchNews, contentKeys } from "@/lib/content";
import { NewsCard } from "@/components/news/NewsCard";
import { RequestFeedback } from "@/components/RequestFeedback";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/creator/news/")({ component: NewsFeed });

export function NewsFeed() {
  const { t, lang } = useI18n();
  const filters = { lang };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: contentKeys.news(filters),
    queryFn: () => fetchNews(filters),
  });
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4 lg:max-w-5xl">
      <h1 className="font-display text-xl font-bold">{t("app.news.title")}</h1>
      {isLoading ? (
        <p role="status" className="text-sm">{t("common.loading")}</p>
      ) : error && !data ? (
        <RequestFeedback error={error} retry={() => void refetch()} />
      ) : !data?.items.length ? (
        <p className="text-sm text-[var(--color-soft-ink)]">{t("app.news.empty")}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.items.map((it) => (
            <NewsCard key={it.id} item={it} />
          ))}
        </div>
      )}
    </div>
  );
}
