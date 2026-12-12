// The person's name as their sign-in provider gives it (Google sends full_name and name), or ""
// when there is none. Capped to keep an unexpected value from filling the profile header.
export function providerDisplayName(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object") return "";
  const m = metadata as Record<string, unknown>;
  for (const key of ["full_name", "name"]) {
    const value = m[key];
    if (typeof value === "string" && value.trim()) return value.trim().replace(/\s+/g, " ").slice(0, 80);
  }
  return "";
}
