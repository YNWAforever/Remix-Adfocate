import { useEffect } from "react";
import { useI18n } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n.dict";
import { destinationGroups } from "./StudioShell";

const pages: [path: string, zh: string, en: string][] = [
  ...destinationGroups.flatMap(([, , links]) => links.map(([to, zh, en]): [string, string, string] => [to, zh, en])),
  ["/creator/notifications", "通知", "Notifications"],
  ["/creator/more", "更多", "More"],
  ["/creator/onboarding", "新手設定", "Get started"],
  ["/creator/login", "登入", "Sign in"],
];

/** The tab name for a creator page, or null when the page has none. */
export function studioPageTitle(pathname: string, lang: Locale): string | null {
  const path = pathname.replace(/\/+$/, "");
  const page = pages.find(([to]) => path === to || (to !== "/creator" && path.startsWith(`${to}/`)));
  return page ? `${lang === "en" ? page[2] : page[1]} · Adfocate` : null;
}

/** Names the browser tab after the page, so tabs, history and screen readers can tell pages apart. */
export function useStudioPageTitle(pathname: string) {
  const { lang } = useI18n();
  const title = studioPageTitle(pathname, lang);
  useEffect(() => {
    if (!title) return;
    const siteTitle = document.title;
    document.title = title;
    return () => { document.title = siteTitle; };
  }, [title]);
}
