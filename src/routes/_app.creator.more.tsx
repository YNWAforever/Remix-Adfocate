import { Link2, MessageCircle, Newspaper, Wallet } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MORE_NAV_ITEMS } from "@/components/navItems";
import { NotificationBadge } from "@/components/NotificationBadge";
import { useI18n } from "@/lib/i18n";
import { STUDIO_SHELL } from "@/lib/features";

export const Route = createFileRoute("/_app/creator/more")({ component: More });

function More() {
  const { t, lang } = useI18n();
  return <div className="mx-auto max-w-3xl space-y-5 p-4">
    <h1 className="font-heading text-2xl font-bold">{t("app.nav.more")}</h1>
    <nav aria-label={t("app.nav.more")} className="grid gap-3 sm:grid-cols-2">
      {STUDIO_SHELL && <><Link to="/creator/chats" className="s-btn"><MessageCircle size={16} aria-hidden/> {lang === "en" ? "Chats & briefs" : "討論與成果"}</Link><Link to="/creator/connections" className="s-btn"><Link2 size={16} aria-hidden/> {lang === "en" ? "Connections" : "已連接帳號"}</Link><Link to="/creator/wallet" className="s-btn"><Wallet size={16} aria-hidden/> {lang === "en" ? "Wallet" : "積分錢包"}</Link><Link to="/creator/news" className="s-btn"><Newspaper size={16} aria-hidden/> {lang === "en" ? "News" : "最新消息"}</Link></>}
      {MORE_NAV_ITEMS.map(({ to, labelKey, icon: Icon, showUnreadBadge }) => <Link key={to} to={to}
        className="flex min-h-11 items-center gap-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        <Icon size={20} aria-hidden="true" /><span>{t(labelKey)}</span>{showUnreadBadge ? <NotificationBadge /> : null}
      </Link>)}
    </nav>
  </div>;
}
