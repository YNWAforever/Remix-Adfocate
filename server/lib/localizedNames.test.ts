import { describe, expect, it, vi } from "vitest";
import { englishCopy, localizeRow, requestLang, withEnglish } from "./localizedNames.js";

const context = (header?: string, query?: string) => ({
  req: { header: (name: string) => (name === "x-adfocate-lang" ? header : undefined), query: (name: string) => (name === "lang" ? query : undefined) },
}) as unknown as Parameters<typeof requestLang>[0];

function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: { table?: string; columns?: string; key?: string; values?: string[]; eq?: [string, string] } = {};
  const query = Object.assign(Promise.resolve(result), {
    eq: vi.fn((column: string, value: string) => { calls.eq = [column, value]; return Promise.resolve(result); }),
  });
  const client = {
    from: (table: string) => {
      calls.table = table;
      return { select: (columns: string) => { calls.columns = columns; return { in: (key: string, values: string[]) => { calls.key = key; calls.values = values; return query; } }; } };
    },
  };
  return { client, calls };
}

describe("requestLang", () => {
  it("reads the studio's language header, then ?lang, and defaults to Chinese", () => {
    expect(requestLang(context("en"))).toBe("en");
    expect(requestLang(context(undefined, "en"))).toBe("en");
    expect(requestLang(context("zh", "en"))).toBe("zh");
    expect(requestLang(context())).toBe("zh");
  });
});

describe("withEnglish", () => {
  it("uses filled-in English and keeps the original where English is blank", () => {
    const row = { id: "m1", title: "寵物日常", description: "拍攝寵物" };
    expect(withEnglish(row, "missions", { title_en: " Pet life ", description_en: "  " })).toEqual({ id: "m1", title: "Pet life", description: "拍攝寵物" });
    expect(withEnglish(row, "missions", undefined)).toBe(row);
  });

  it("only replaces fields the row already has", () => {
    expect(withEnglish({ name: "電子書" }, "redemption_gifts", { name_en: "E-book", description_en: "A guide" })).toEqual({ name: "E-book" });
  });
});

describe("localizeRow", () => {
  it("applies English for English readers and always drops the English columns", () => {
    const row = { title: "寵物日常", title_en: "Pet life", description: "拍攝寵物", description_en: null };
    expect(localizeRow(row, "missions", "en")).toEqual({ title: "Pet life", description: "拍攝寵物" });
    expect(localizeRow(row, "missions", "zh")).toEqual({ title: "寵物日常", description: "拍攝寵物" });
  });
});

describe("englishCopy", () => {
  it("reads only the English columns for the rows asked for, scoped to the workspace when given", async () => {
    const { client, calls } = fakeClient({ data: [{ slug: "ugc-pet", title_en: "Pet life", description_en: null }], error: null });
    const copy = await englishCopy(client, "missions", "slug", ["ugc-pet", "ugc-pet", null], "ws-1");
    expect(calls).toMatchObject({ table: "missions", columns: "slug,title_en,description_en", key: "slug", values: ["ugc-pet"], eq: ["workspace_id", "ws-1"] });
    expect(copy.get("ugc-pet")).toMatchObject({ title_en: "Pet life" });
  });

  it("returns nothing when the columns are missing, so names fall back to the original", async () => {
    const { client } = fakeClient({ data: null, error: { code: "42703", message: "column missions.title_en does not exist" } });
    expect((await englishCopy(client, "missions", "id", ["m1"])).size).toBe(0);
  });

  it("does not query when there is nothing to look up", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    expect((await englishCopy(client, "redemption_gifts", "id", [undefined])).size).toBe(0);
    expect(calls.table).toBeUndefined();
  });
});
