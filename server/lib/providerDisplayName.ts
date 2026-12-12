import { PROFILE_LIMITS } from "./profileInput.js";

// The person's name as their sign-in provider gives it (Google sends full_name and name), or ""
// when there is none. Capped at the profile limit, counted in code points like the profile
// validator, so a later profile save that resends the name is still accepted.
export function providerDisplayName(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object") return "";
  const m = metadata as Record<string, unknown>;
  for (const key of ["full_name", "name"]) {
    const value = m[key];
    if (typeof value === "string" && value.trim()) {
      return [...value.trim().replace(/\s+/g, " ")].slice(0, PROFILE_LIMITS.displayName).join("").trimEnd();
    }
  }
  return "";
}
