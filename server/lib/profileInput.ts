// Bounds for creator-editable profile fields. These values are shown to operators, brands
// and (masked) on public passports, so unbounded or wrongly-typed input is refused up front.

export const PROFILE_LIMITS = { displayName: 60, categories: 20, category: 40, handles: 10, handle: 100, url: 2048 } as const;

const len = (s: string) => [...s].length; // code points, so Chinese text counts per character

// categories and social_handles are NOT NULL columns: clear them with [], not null.
export function profileInputError(body: Record<string, unknown>): string | null {
  const { display_name, categories, social_handles, avatar_url, step } = body;
  if (display_name !== undefined && display_name !== null
    && (typeof display_name !== "string" || len(display_name) > PROFILE_LIMITS.displayName)) return "display_name";
  if (categories !== undefined
    && (!Array.isArray(categories) || categories.length > PROFILE_LIMITS.categories
      || categories.some((c) => typeof c !== "string" || len(c) > PROFILE_LIMITS.category))) return "categories";
  if (social_handles !== undefined
    && (!Array.isArray(social_handles) || social_handles.length > PROFILE_LIMITS.handles
      || social_handles.some((h) => {
        if (!h || typeof h !== "object") return true;
        const row = h as { platform?: unknown; handle?: unknown; followers?: unknown; verified?: unknown };
        if (typeof row.platform !== "string" || !row.platform.trim() || len(row.platform) > PROFILE_LIMITS.category) return true;
        if (typeof row.handle !== "string" || !row.handle.trim() || len(row.handle) > PROFILE_LIMITS.handle) return true;
        if (row.followers !== undefined && row.followers !== null
          && (typeof row.followers !== "number" || !Number.isFinite(row.followers) || row.followers < 0)) return true;
        if (row.verified !== undefined && typeof row.verified !== "boolean") return true;
        return JSON.stringify(h).length > 4 * PROFILE_LIMITS.handle;
      }))) return "social_handles";
  if (avatar_url !== undefined && avatar_url !== null
    && (typeof avatar_url !== "string" || avatar_url.length > PROFILE_LIMITS.url || !/^https?:\/\//i.test(avatar_url))) return "avatar_url";
  if (step !== undefined && (typeof step !== "number" || !Number.isInteger(step) || step < 1 || step > 5)) return "step";
  return null;
}

export type OnboardingSocialInput = { platform: string; handle: string; followers: number | null };

export function parseOnboardingSocialInput(body: unknown):
  | { ok: true; value: OnboardingSocialInput }
  | { ok: false; field: "platform" | "handle" | "followers" } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "platform" };
  const raw = body as Record<string, unknown>;
  if (typeof raw.platform !== "string") return { ok: false, field: "platform" };
  const platform = raw.platform.trim();
  if (!platform || len(platform) > PROFILE_LIMITS.category) return { ok: false, field: "platform" };
  if (typeof raw.handle !== "string") return { ok: false, field: "handle" };
  const handle = raw.handle.trim();
  if (!handle || len(handle) > PROFILE_LIMITS.handle) return { ok: false, field: "handle" };
  let followers: number | null = null;
  if (raw.followers !== undefined && raw.followers !== null) {
    if (typeof raw.followers !== "number" || !Number.isSafeInteger(raw.followers)
      || raw.followers < 0 || raw.followers > 1_000_000_000) return { ok: false, field: "followers" };
    followers = raw.followers;
  }
  return { ok: true, value: { platform, handle, followers } };
}
