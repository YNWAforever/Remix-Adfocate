import { describe, expect, it } from "vitest";
import { dict } from "@/lib/i18n.dict";
import { LEVELS } from "@/lib/levels";

// Copy the creator studio shows. Staff console and brand studio text is left out:
// those readers work with the agency directly.
const creatorEntries = (Object.keys(dict) as (keyof typeof dict)[]).flatMap((lang) =>
  Object.entries(dict[lang])
    .filter(([key]) => key.startsWith("app.") && !key.startsWith("app.admin.") && !key.startsWith("app.brand."))
    .map(([key, text]) => ({ lang, key, text: String(text) })),
);

describe("creator studio copy", () => {
  it("does not name the agency behind Adfocate", () => {
    expect(creatorEntries.filter(({ text }) => /Fimmick/i.test(text))).toEqual([]);
  });

  it("only promises what a level really opens: its missions and courses", () => {
    for (const level of LEVELS.filter((l) => l.unlockKey)) {
      for (const lang of ["en", "zh"] as const) {
        const text = dict[lang][level.unlockKey as keyof (typeof dict)["en"]];
        expect(text).toContain(level.id);
        expect(text).not.toMatch(/affiliate|live commerce|Copilot|Finance|Capital|CPM|聯盟|直播|資本|資金/i);
      }
    }
  });
});
