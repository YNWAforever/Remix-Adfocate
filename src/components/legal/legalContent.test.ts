import { describe, expect, it } from "vitest";
import { REWARD_TIMING } from "@/data/creatorTerms";
import { LEGAL_VERSIONS } from "@/lib/legalVersions";
import { terms } from "./legalContent";

describe("Terms", () => {
  it("promises the same payment timing as the home page, for points and cash", () => {
    const clause = terms.sections.find(section => /rewards are paid/i.test(section.heading.en))!;
    for (const lang of ["en", "zh"] as const) expect(clause.body[lang]).toContain(REWARD_TIMING[lang]);
    expect(clause.body.en).toMatch(/points and any cash reward/);
    expect(clause.body.zh).toMatch(/積分.*現金獎勵/);
  });

  it("numbers its clauses in order, and dates them to the version creators accept", () => {
    terms.sections.forEach((section, i) => {
      expect(section.heading.en.startsWith(`${i + 1}. `)).toBe(true);
      expect(section.heading.zh.startsWith(`${i + 1}. `)).toBe(true);
    });
    const [year, month] = LEGAL_VERSIONS.terms.split("-").map(Number);
    expect(terms.updated!.zh).toBe(`${year}年${month}月`);
  });
});
