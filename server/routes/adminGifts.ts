import { Hono } from "hono";
import type { AdminEnv } from "../lib/staffAuth.js";
import { serviceClient } from "../lib/supabase.js";
import { dbError } from "../lib/httpErrors.js";
import { validateGift, type GiftInput } from "../lib/giftAuthoring.js";

// Staff management of the rewards creators redeem points for. The staff workspace middleware in
// admin.ts has already resolved the caller's authorized workspace (from ?workspace, ?ws or the
// header, as an id or slug) and checked that any `:id` belongs to it. Adding codes stays at
// POST /gifts/:id/codes.
export const adminGiftRoutes = new Hono<AdminEnv>();

const GIFT_COLS = "id, workspace_id, name, description, category, points_cost, stock_qty, stock_remaining, gift_type, image_url, status, valid_from, valid_to, created_at";

adminGiftRoutes.get("/gifts", async (c) => {
  const workspace = c.get("authorizedWorkspace").workspaceId;
  const svc = serviceClient();
  const { data, error } = await svc.from("redemption_gifts").select(GIFT_COLS)
    .eq("workspace_id", workspace).order("created_at", { ascending: false });
  if (error) return dbError(c, error, "db_error", 500);
  const gifts = data ?? [];
  // Codes left to give out, counted exactly per gift (a head-only count is not row-limited).
  const counts = await Promise.all(gifts.map((gift) => svc.from("redemption_codes")
    .select("id", { count: "exact", head: true }).eq("gift_id", gift.id).eq("status", "available")));
  const failed = counts.find((result) => result.error);
  if (failed?.error) return dbError(c, failed.error, "db_error", 500);
  return c.json({ gifts: gifts.map((gift, index) => ({ ...gift, codes_available: counts[index].count ?? 0 })) });
});

adminGiftRoutes.post("/gifts", async (c) => {
  const workspace = c.get("authorizedWorkspace").workspaceId;
  const body = await c.req.json<GiftInput>().catch(() => ({}) as GiftInput);
  const result = validateGift(body, "create");
  if (!result.ok) return c.json({ error: "請修正欄位後再儲存", code: "validation", fields: result.errors }, 422);
  // A new gift has no codes yet, so it starts with no stock; codes added later raise it.
  const { data, error } = await serviceClient().from("redemption_gifts")
    .insert({ status: "available", ...result.write, workspace_id: workspace, stock_qty: 0, stock_remaining: 0 })
    .select(GIFT_COLS).single();
  if (error) return dbError(c, error, "db_error", 500);
  return c.json({ gift: { ...data, codes_available: 0 } }, 201);
});

adminGiftRoutes.patch("/gifts/:id", async (c) => {
  const svc = serviceClient();
  const { data: existing, error: readError } = await svc.from("redemption_gifts")
    .select("id, valid_from, valid_to").eq("id", c.req.param("id")).maybeSingle();
  if (readError) return dbError(c, readError, "db_error", 500);
  if (!existing) return c.json({ error: "not_found", code: "not_found" }, 404);
  const body = await c.req.json<GiftInput>().catch(() => ({}) as GiftInput);
  const result = validateGift(body, "edit", existing);
  if (!result.ok) return c.json({ error: "請修正欄位後再儲存", code: "validation", fields: result.errors }, 422);
  if (Object.keys(result.write).length === 0) return c.json({ error: "Nothing to update", code: "bad_request" }, 400);
  const { data, error } = await svc.from("redemption_gifts").update(result.write).eq("id", existing.id).select(GIFT_COLS).single();
  if (error) return dbError(c, error, "db_error", 500);
  return c.json({ gift: data });
});
