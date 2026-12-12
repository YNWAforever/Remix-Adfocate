import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LEVELS } from "@/lib/levels";
import { dict } from "@/lib/i18n.dict";

// docs/content/academy-quick-guides.md holds the Quick Guide bodies staff paste into the admin
// Academy editor. These checks keep that copy in step with the app.
// Windows checkouts may convert the file to CRLF line endings; the section parsing expects LF.
const doc = readFileSync(resolve("docs/content/academy-quick-guides.md"), "utf8").replace(/\r\n/g, "\n");
const SLUGS = ["account", "leveling", "missions", "submission", "points", "redemption", "wallet", "profile"];

function bodies(slug: string) {
  const section = doc.split(/^## /m).find((part) => part.startsWith(`${slug}\n`)) ?? "";
  const body = (lang: "zh" | "en") => section.match(new RegExp(`### body_${lang}\\n\\n\`\`\`\`markdown\\n([\\s\\S]*?)\`\`\`\``))?.[1]?.trim() ?? "";
  return { zh: body("zh"), en: body("en") };
}

describe("Academy Quick Guides content", () => {
  it.each(SLUGS)("has a Chinese and an English body for %s", (slug) => {
    const { zh, en } = bodies(slug);
    expect(zh.length).toBeGreaterThan(80);
    expect(en.length).toBeGreaterThan(80);
    expect(en).not.toMatch(/[㐀-鿿]/);
  });

  it("writes Chinese in written rather than spoken Cantonese", () => {
    for (const slug of SLUGS) expect(bodies(slug).zh).not.toMatch(/[嘅係喺咗啲嚟唔]/);
  });

  it("closes bold text where Markdown can render it after Chinese punctuation", () => {
    // "**…。**text" stays literal: the closing ** is not right-flanking after full-width punctuation.
    for (const slug of SLUGS) expect(bodies(slug).zh).not.toMatch(/[。，、：；！？]\*\*[^\s]/);
  });

  it("lists every level with the XP the app actually requires, in both languages", () => {
    const { zh, en } = bodies("leveling");
    for (const level of LEVELS) {
      const xp = level.xpRequired.toLocaleString("en-US");
      expect(en).toContain(`| ${level.id} | ${dict.en[level.labelKey]} | ${xp} |`);
      expect(zh).toContain(`| ${level.id} | ${dict.zh[level.labelKey]} | ${xp} |`);
    }
  });

  it("does not describe features that have not launched or name the agency", () => {
    expect(doc).not.toMatch(/affiliate|live (shopping|commerce)|Adfoplace|commission|聯盟|直播|佣金/i);
    for (const slug of SLUGS) {
      const { zh, en } = bodies(slug);
      expect(`${zh}\n${en}`).not.toMatch(/Fimmick/i);
    }
  });
});
