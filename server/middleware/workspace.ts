import type { MiddlewareHandler } from "hono";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { Env } from "../app.js";
import { makeUserClient } from "../lib/supabase.js";
import { dbError } from "../lib/httpErrors.js";

/** The auth service could not answer, as opposed to answering that the token is bad. */
export function isAuthOutage(error: { status?: number } | null | undefined): boolean {
  return isAuthRetryableFetchError(error) || error?.status === 429 || (error?.status ?? 0) >= 500;
}

export const workspaceAuth: MiddlewareHandler<Env> = async (c, next) => {
  const auth = c.req.header("Authorization");
  const jwt = auth?.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!jwt) return c.json({ error: "Missing bearer token", code: "no_auth" }, 401);

  const slug = c.req.header("X-Workspace-Slug");
  if (!slug) return c.json({ error: "Missing workspace", code: "no_workspace" }, 400);

  const supabase = makeUserClient(jwt);
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  // The client signs out on 401/403, so an outage must not look like a rejected session.
  if (isAuthOutage(userErr)) return dbError(c, userErr, "auth_unavailable", 503);
  if (userErr || !userData.user) {
    return c.json({ error: "Invalid token", code: "bad_token" }, 401);
  }

  // Resolve workspace by slug and verify the creator belongs to it.
  const { data: creator, error: creatorErr } = await supabase
    .from("creators")
    .select("id, workspace_id, status, workspaces!creators_workspace_id_fkey!inner(slug)")
    .eq("workspaces.slug", slug)
    .single();

  // PGRST116 = no matching row: a real "not in this workspace".
  if (creatorErr && creatorErr.code !== "PGRST116") return dbError(c, creatorErr, "auth_unavailable", 503);
  if (!creator) {
    return c.json({ error: "Creator not in workspace", code: "forbidden" }, 403);
  }
  // A deleted (anonymised) account's still-unexpired access token must not keep working, except
  // to retry the deletion itself so a partly failed cleanup can complete.
  const finishingDeletion = c.req.method === "POST" && c.req.path.endsWith("/me/delete");
  if ((creator as { status?: string }).status === "deleted" && !finishingDeletion) {
    return c.json({ error: "Account deleted", code: "account_deleted" }, 401);
  }

  c.set("jwt", jwt);
  c.set("userId", userData.user.id);
  c.set("workspaceId", creator.workspace_id as string);
  await next();
};
