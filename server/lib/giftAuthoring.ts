// Validation for staff-authored redemption gifts (the rewards creators spend points on).
// Stock is not edited here: it follows the codes added to a gift, one code per redemption.

export const GIFT_TYPES = ["voucher", "physical", "digital", "experience"] as const;
export const GIFT_STATUSES = ["available", "closed"] as const;
export const MAX_GIFT_NAME_LEN = 120;
export const MAX_GIFT_DESCRIPTION_LEN = 1000;
export const MAX_GIFT_CATEGORY_LEN = 40;
export const MAX_POINTS_COST = 1_000_000;

export type GiftInput = {
  name?: unknown;
  description?: unknown;
  category?: unknown;
  points_cost?: unknown;
  gift_type?: unknown;
  image_url?: unknown;
  status?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
};

export type GiftWrite = Partial<{
  name: string;
  description: string | null;
  category: string | null;
  points_cost: number;
  gift_type: (typeof GIFT_TYPES)[number];
  image_url: string | null;
  status: (typeof GIFT_STATUSES)[number];
  valid_from: string | null;
  valid_to: string | null;
}>;

const FIELDS = ["name", "description", "category", "points_cost", "gift_type", "image_url", "status", "valid_from", "valid_to"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const has = (input: GiftInput, field: keyof GiftInput) => Object.prototype.hasOwnProperty.call(input, field);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function isDate(value: string) {
  if (!DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * Checks the fields sent and returns them normalized for the database. `create` requires the
 * name, cost and type; an edit checks only what it sends. `existing` supplies the other end of
 * the date window when an edit changes only one of them.
 */
export function validateGift(
  input: GiftInput,
  mode: "create" | "edit",
  existing?: { valid_from: string | null; valid_to: string | null },
): { ok: true; write: GiftWrite } | { ok: false; errors: Record<string, string> } {
  if (!input || typeof input !== "object" || Array.isArray(input)) input = {};
  const errors: Record<string, string> = {};
  const write: GiftWrite = {};
  const wants = (field: keyof GiftInput) => mode === "create" || has(input, field);

  if (wants("name")) {
    const name = text(input.name);
    if (!name) errors.name = "請輸入獎賞名稱";
    else if (name.length > MAX_GIFT_NAME_LEN) errors.name = `不可超過 ${MAX_GIFT_NAME_LEN} 字`;
    else write.name = name;
  }
  for (const [field, max] of [["description", MAX_GIFT_DESCRIPTION_LEN], ["category", MAX_GIFT_CATEGORY_LEN]] as const) {
    if (!has(input, field)) continue;
    const value = input[field];
    if (value != null && typeof value !== "string") errors[field] = "格式無效";
    else if (text(value).length > max) errors[field] = `不可超過 ${max} 字`;
    else write[field] = text(value) || null;
  }
  if (wants("points_cost")) {
    const cost = input.points_cost;
    if (typeof cost !== "number" || !Number.isInteger(cost) || cost < 1 || cost > MAX_POINTS_COST) {
      errors.points_cost = `所需積分須為 1 至 ${MAX_POINTS_COST.toLocaleString("en-US")} 的整數`;
    } else write.points_cost = cost;
  }
  if (wants("gift_type")) {
    if (!GIFT_TYPES.includes(input.gift_type as (typeof GIFT_TYPES)[number])) errors.gift_type = "請選擇獎賞類型";
    else write.gift_type = input.gift_type as (typeof GIFT_TYPES)[number];
  }
  if (has(input, "image_url")) {
    const url = input.image_url;
    if (url != null && typeof url !== "string") errors.image_url = "格式無效";
    else if (text(url) && !isHttpsUrl(text(url))) errors.image_url = "請使用 https:// 圖片網址";
    else write.image_url = text(url) || null;
  }
  if (has(input, "status")) {
    if (!GIFT_STATUSES.includes(input.status as (typeof GIFT_STATUSES)[number])) errors.status = "狀態無效";
    else write.status = input.status as (typeof GIFT_STATUSES)[number];
  }
  for (const field of ["valid_from", "valid_to"] as const) {
    if (!has(input, field)) continue;
    const value = input[field];
    if (value == null || value === "") write[field] = null;
    else if (typeof value !== "string" || !isDate(value)) errors[field] = "日期格式須為 YYYY-MM-DD";
    else write[field] = value;
  }
  const from = write.valid_from !== undefined ? write.valid_from : existing?.valid_from ?? null;
  const to = write.valid_to !== undefined ? write.valid_to : existing?.valid_to ?? null;
  if (!errors.valid_from && !errors.valid_to && from && to && from > to) errors.valid_to = "結束日期須在開始日期之後";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  // Only the known fields reach the database.
  for (const key of Object.keys(write)) if (!(FIELDS as readonly string[]).includes(key)) delete (write as Record<string, unknown>)[key];
  return { ok: true, write };
}
