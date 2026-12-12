import { describe, expect, it } from "vitest";
import { dict } from "@/lib/i18n.dict";
import { pointEntryLabel, type Txn } from "./kocmax";

const entry = (over: Partial<Txn>): Txn => ({ id: "t", type: "bonus", delta: 100, balance_after: 100, created_at: "2026-12-12T00:00:00Z", ...over });
const tFor = (lang: "en" | "zh") => (key: string, params?: Record<string, string | number>) =>
  (dict[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(params?.[k] ?? ""));

describe("pointEntryLabel", () => {
  it("labels system entries in the reader's language", () => {
    expect(pointEntryLabel(entry({ source_ref: "welcome", description: "迎新獎賞 100 積分" }), tFor("en"))).toBe("Welcome bonus: 100 points");
    expect(pointEntryLabel(entry({ source_ref: "welcome" }), tFor("zh"))).toBe("迎新獎賞 100 積分");
    expect(pointEntryLabel(entry({ source_ref: "campaign_bonus:c1:u1", description: "挑戰完成獎賞" }), tFor("en"))).toBe("Challenge completion bonus");
  });

  it("keeps other entries' own text", () => {
    expect(pointEntryLabel(entry({ source_ref: "submission:1", description: "美容精華試用" }), tFor("en"))).toBe("美容精華試用");
    expect(pointEntryLabel(entry({ description: undefined, type: "redeem" }), tFor("en"))).toBe("redeem");
  });
});
