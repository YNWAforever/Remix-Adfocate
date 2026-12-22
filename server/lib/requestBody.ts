import type { Context } from "hono";

/** Parse a JSON object body. Malformed JSON and non-objects (null, arrays, scalars) become {},
 *  so handlers reach their own validation instead of dereferencing null. */
// Handlers validate each field themselves; T only names the fields they expect.
export async function readJsonObject<T extends object = Record<string, unknown>>(c: Pick<Context, "req">): Promise<T> {
  const value: unknown = await c.req.json<unknown>().catch(() => null);
  return (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as T;
}
