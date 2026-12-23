import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "../app.js";
import { makeUserClient, serviceClient } from "../lib/supabase.js";
import type { PostgrestError } from "@supabase/supabase-js";
import { dbError } from "../lib/httpErrors.js";
import { englishCopy, requestLang, withEnglish } from "../lib/localizedNames.js";

export const redemptionRoutes = new Hono<Env>();

// RPC raise-messages double as stable codes. Map them to HTTP; anything else is a 500.
const RPC_409 = new Set([
  "insufficient_points", "out_of_stock", "closed", "not_authenticated", "request_conflict",
]);
function rpcError(c: Context<Env>, error: PostgrestError) {
  const msg = error.message ?? "";
  if (error.code === "22P02") return c.json({ error: "Valid gift_id required", code: "bad_request" }, 400);
  if (msg === "not_found") return c.json({ error: msg, code: msg }, 404);
  if (RPC_409.has(msg)) return c.json({ error: msg, code: msg }, 409);
  return dbError(c, { message: msg }, "db_error", 500);
}

redemptionRoutes.get("/gifts", async (c) => {
  const category = c.req.query("category");
  const supabase = makeUserClient(c.get("jwt"));
  let q = supabase
    .from("redemption_gifts")
    .select("id, name, description, category, points_cost, stock_remaining, gift_type, image_url, status")
    .eq("workspace_id", c.get("workspaceId"))
    .eq("status", "available")          // staff can switch a gift off; it leaves the shop
    .order("points_cost", { ascending: true });
  if (category && category !== "全部") q = q.eq("category", category);
  const { data, error } = await q;
  if (error) return dbError(c, error, "db_error", 500);
  const gifts = data ?? [];
  if (gifts.length === 0) return c.json({ gifts });
  // Redeeming claims a code from the gift's pool, so a gift without available codes cannot be
  // redeemed whatever its stock counter says. The pool has no authenticated grant (codes stay
  // secret until issued); count it per gift with the service client. A count query returns no
  // rows, so it is exact however large the pool and is not cut off by the API's row limit.
  const svc = serviceClient();
  const counts = await Promise.all(gifts.map((g) => svc
    .from("redemption_codes")
    .select("id", { count: "exact", head: true })
    .eq("gift_id", g.id)
    .eq("status", "available")));
  const failed = counts.find((r) => r.error);
  if (failed?.error) return dbError(c, failed.error, "db_error", 500);
  const english = requestLang(c) === "en" ? await englishCopy(supabase, "redemption_gifts", "id", gifts.map((g) => g.id)) : new Map();
  return c.json({
    gifts: gifts.map((g, i) => ({
      ...withEnglish(g, "redemption_gifts", english.get(g.id)),
      stock_remaining: Math.min(g.stock_remaining, counts[i].count ?? 0),
    })),
  });
});

/** Redeem a gift → atomic point deduction + code claim. Returns the redemption (incl. code). */
redemptionRoutes.post("/redeem", async (c) => {
  const body = await c.req.json<{ gift_id?: string; client_request_id?: unknown }>().catch(() => null);
  const { gift_id, client_request_id } = body ?? {};
  if (!gift_id) return c.json({ error: "gift_id required", code: "bad_request" }, 400);
  if (client_request_id !== undefined && (typeof client_request_id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(client_request_id))) {
    return c.json({ error: "Valid client_request_id required", code: "bad_request" }, 400);
  }
  const supabase = makeUserClient(c.get("jwt"));
  // Old callers without an intent retain their distinct-new-redemption contract.
  const { data, error } = await supabase.rpc(client_request_id === undefined ? "redeem_gift" : "redeem_gift_with_request",
    client_request_id === undefined ? { p_gift: gift_id } : { p_gift: gift_id, p_request_id: client_request_id });
  if (error) return rpcError(c, error);
  return c.json(data);
});

/** The caller's redemption history (joined to the gift name). */
redemptionRoutes.get("/history", async (c) => {
  const supabase = makeUserClient(c.get("jwt"));
  const { data, error } = await supabase
    .from("redemptions")
    .select("id, gift_id, code, points_spent, status, created_at, redemption_gifts(name)")
    .eq("creator_id", c.get("userId"))
    .order("created_at", { ascending: false });
  if (error) return dbError(c, error, "db_error", 500);
  const rows = data ?? [];
  const english = requestLang(c) === "en" ? await englishCopy(supabase, "redemption_gifts", "id", rows.map((r) => r.gift_id)) : new Map();
  return c.json({
    redemptions: rows.map(({ gift_id, redemption_gifts: gift, ...redemption }) => ({
      ...redemption,
      redemption_gifts: gift && !Array.isArray(gift) ? withEnglish(gift, "redemption_gifts", english.get(gift_id)) : gift,
    })),
  });
});
