/**
 * The creator studio used to live at the site root (/home, /mission, /my, …).
 * It now lives under /creator so adfocate.com/ can be the marketing site.
 * Old links (emails, bookmarks, notifications) are upgraded here and redirected
 * by the root route. The server and database still return OAuth users to
 * /connections (a checked column value), so that redirect must keep the #fragment.
 */
const RENAMED: Record<string, string> = {
  home: "/creator",
  studio: "/creator/chats",
  mission: "/creator/missions",
  my: "/creator/my-work",
  guide: "/creator/academy",
  redemption: "/creator/rewards",
};

const MOVED = [
  "wallet", "campaigns", "connections", "explore", "match", "more", "news",
  "notifications", "profile", "onboarding",
] as const;

const LEGACY = new RegExp(`^/(${[...Object.keys(RENAMED), ...MOVED, "passport"].join("|")})(?=/|$)`);

/** Returns the new path for an old creator-studio path, or null when it isn't one. */
export function upgradeLegacyPath(pathname: string): string | null {
  const match = LEGACY.exec(pathname);
  if (!match) return null;
  const segment = match[1];
  const rest = pathname.slice(match[0].length);
  // /passport/<token> is the public shared passport and keeps its URL.
  if (segment === "passport") return rest === "" || rest === "/" ? "/creator/passport" : null;
  const base = RENAMED[segment] ?? `/creator/${segment}`;
  return `${base}${rest === "/" ? "" : rest}`;
}

/** Studio pages a creator may be sent back to after sign-in (never the sign-in or setup pages). */
export function isCreatorReturnPath(pathname: string): boolean {
  return /^\/creator(\/|$)/.test(pathname) && !/^\/creator\/(login|onboarding)(\/|$)/.test(pathname);
}
