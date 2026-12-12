import type { Context } from "hono";

/** The studio sends the reader's language on every API call; `?lang=en` is accepted too. */
export type NameLang = "zh" | "en";

export function requestLang(c: Pick<Context, "req">): NameLang {
  const header = c.req.header("x-adfocate-lang");
  return (header ?? c.req.query("lang")) === "en" ? "en" : "zh";
}

// Missions and redemption gifts carry an optional English copy of their name and description
// (20261212090000_bilingual_names). English readers get it where it is filled in; everyone else,
// and any blank field, keeps the original.
const ENGLISH_FIELDS = {
  missions: { title: "title_en", description: "description_en" },
  redemption_gifts: { name: "name_en", description: "description_en" },
} as const;

type NameTable = keyof typeof ENGLISH_FIELDS;
type Row = Record<string, unknown>;
type EnglishCopy = Map<string, Row>;

// Typed loosely: matching a generated Supabase client against a structural type is too deep for tsc.
type NameResult = PromiseLike<{ data: unknown; error: unknown }> & { eq(column: string, value: string): NameResult };
type NameQuery = { select(columns: string): { in(column: string, values: string[]): NameResult } };
type NameClient = { from: (table: NameTable) => unknown };

/** English copies keyed by `key`. Reads only the rows asked for, and returns nothing on any error:
 *  before the migration is applied the columns do not exist, and names fall back to the original. */
export async function englishCopy(
  client: NameClient, table: NameTable, key: "id" | "slug", values: Array<string | null | undefined>, workspaceId?: string,
): Promise<EnglishCopy> {
  const wanted = [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
  if (wanted.length === 0) return new Map();
  const columns = [key, ...Object.values(ENGLISH_FIELDS[table])].join(",");
  try {
    // Slugs are unique per workspace only, so a slug lookup is scoped when the caller can say which.
    const query = (client.from(table) as NameQuery).select(columns).in(key, wanted);
    const { data, error } = await (workspaceId ? query.eq("workspace_id", workspaceId) : query);
    if (error || !Array.isArray(data)) return new Map();
    return new Map((data as Row[]).map((row) => [String(row[key]), row]));
  } catch {
    return new Map();
  }
}

/** A copy of `row` with its name fields replaced by the English copy where one is filled in. */
export function withEnglish<T extends Row>(row: T, table: NameTable, english: Row | undefined): T {
  if (!english) return row;
  const out: Row = { ...row };
  for (const [field, englishField] of Object.entries(ENGLISH_FIELDS[table])) {
    const value = english[englishField];
    if (field in out && typeof value === "string" && value.trim()) out[field] = value.trim();
  }
  return out as T;
}

/** Drops the English columns a `select("*")` row carries, after applying them for English readers. */
export function localizeRow<T extends Row>(row: T, table: NameTable, lang: NameLang): T {
  const fields = Object.values(ENGLISH_FIELDS[table]) as string[];
  const localized = lang === "en" ? withEnglish(row, table, row) : row;
  const out: Row = { ...localized };
  for (const field of fields) delete out[field];
  return out as T;
}
