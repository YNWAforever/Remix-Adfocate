import { describe, expect, it } from "vitest";
import { MAX_GIFT_NAME_LEN, validateGift } from "./giftAuthoring.js";

const valid = { name: " HK$50 現金券 ", points_cost: 500, gift_type: "voucher" };

describe("validateGift", () => {
  it("treats a non-object JSON body as empty input", () => {
    expect(validateGift(null as never, "create").ok).toBe(false);
    expect(validateGift([] as never, "edit").ok).toBe(true);
  });

  it("creates with a name, a whole-number cost and a known type, trimming text and blanking empty fields", () => {
    expect(validateGift({ ...valid, description: "  ", category: " 現金券 ", image_url: "" }, "create")).toEqual({
      ok: true,
      write: { name: "HK$50 現金券", points_cost: 500, gift_type: "voucher", description: null, category: "現金券", image_url: null },
    });
  });

  it("requires the name, cost and type when creating", () => {
    const result = validateGift({}, "create");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["gift_type", "name", "points_cost"]);
  });

  it("rejects bad values", () => {
    const errors = (input: Record<string, unknown>) => { const r = validateGift({ ...valid, ...input }, "create"); return r.ok ? {} : r.errors; };
    expect(errors({ name: "x".repeat(MAX_GIFT_NAME_LEN + 1) })).toHaveProperty("name");
    for (const cost of [0, -5, 1.5, "500", 1_000_001]) expect(errors({ points_cost: cost })).toHaveProperty("points_cost");
    expect(errors({ gift_type: "cash" })).toHaveProperty("gift_type");
    expect(errors({ image_url: "http://example.com/a.png" })).toHaveProperty("image_url");
    expect(errors({ image_url: "https://user:pw@example.com/a.png" })).toHaveProperty("image_url");
    expect(errors({ status: "hidden" })).toHaveProperty("status");
    expect(errors({ valid_from: "2026-02-30" })).toHaveProperty("valid_from");
    expect(errors({ valid_from: "2026-12-31", valid_to: "2026-12-01" })).toHaveProperty("valid_to");
  });

  it("edits only the fields sent, checking the date window against the saved dates", () => {
    expect(validateGift({ status: "closed" }, "edit")).toEqual({ ok: true, write: { status: "closed" } });
    expect(validateGift({ valid_to: "" }, "edit")).toEqual({ ok: true, write: { valid_to: null } });
    const late = validateGift({ valid_to: "2026-01-01" }, "edit", { valid_from: "2026-06-01", valid_to: null });
    expect(late.ok).toBe(false);
  });

  it("never passes stock or workspace fields through", () => {
    const result = validateGift({ ...valid, stock_remaining: 999, workspace_id: "other" } as Record<string, unknown>, "create");
    expect(result.ok && Object.keys(result.write)).toEqual(["name", "points_cost", "gift_type"]);
  });
});
