import { useEffect, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useNotifications, useMarkRead, useMarkAllRead } from "@/lib/queries/kocmax";
import { NotificationCard } from "@/components/notifications/NotificationCard";
import type { NotificationRow } from "@/lib/notifications";

export const Route = createFileRoute("/_app/creator/notifications")({ component: Notifications });

function Notifications() {
  const { t } = useI18n();
  const list = useNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = (list.data?.items ?? []) as NotificationRow[];
  const hasUnread = (list.data?.unread_count ?? 0) > 0;

  // Opening the page marks rows read; keep what was new marked for this visit.
  const newIds = useRef(new Set<string>());
  for (const n of items) if (n.read_at == null) newIds.current.add(n.id);

  // Mark visible unread rows read on open (one-shot per data load).
  useEffect(() => {
    const unreadIds = items.filter((n) => n.read_at == null).map((n) => n.id);
    if (unreadIds.length) markRead.mutate(unreadIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data]);

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 p-4 lg:max-w-3xl">
      <header className="flex items-center gap-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
          <Bell size={22} aria-hidden /> {t("app.notif.title")}
        </h1>
        {hasUnread && (
          <button
            type="button"
            onClick={() => markAll.mutate()}
            className="ml-auto rounded-full border-2 border-[var(--color-ink)] px-3 py-1 font-mono text-xs font-bold"
          >
            {t("app.notif.markAll")}
          </button>
        )}
      </header>

      {list.isLoading && <p role="status" className="text-sm text-[var(--color-soft-ink)]">{t("common.loading")}</p>}
      {list.isError && <div role="alert" className="space-y-2 text-sm">
        <p className="text-[var(--color-magenta)]">{t("common.loadFailed")}</p>
        <button type="button" className="underline" onClick={() => void list.refetch()}>{t("common.retry")}</button>
      </div>}
      {!list.isLoading && !list.isError && items.length === 0 && (
        <p className="rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] p-6 text-center text-sm text-[var(--color-soft-ink)]">
          {t("app.notif.empty")}
        </p>
      )}

      <div className="space-y-2">
        {items.map((n) => <NotificationCard key={n.id} row={n} unread={newIds.current.has(n.id)} />)}
      </div>
    </div>
  );
}
