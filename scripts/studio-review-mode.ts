// Public sample data must never replace a configured login or a production build.
export function studioReviewEnabled(env: Record<string, string | undefined>): boolean {
  return env.VERCEL_ENV === "preview" &&
    env.VITE_STUDIO_REVIEW === "true" &&
    env.VITE_STUDIO_SHELL === "true" && env.VITE_STUDIO_THREADS === "true" &&
    !env.VITE_SUPABASE_URL && !env.VITE_SUPABASE_ANON_KEY;
}
