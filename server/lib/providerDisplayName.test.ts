import { describe, expect, it } from "vitest";
import { providerDisplayName } from "./providerDisplayName";

describe("providerDisplayName", () => {
  it("uses the provider's full name, then its name", () => {
    expect(providerDisplayName({ full_name: "  Chan  Tai Man ", name: "Tai Man" })).toBe("Chan Tai Man");
    expect(providerDisplayName({ name: "Tai Man" })).toBe("Tai Man");
  });

  it("returns nothing for missing, blank or non-text values", () => {
    for (const m of [undefined, null, {}, { full_name: "   " }, { name: 42 }]) expect(providerDisplayName(m)).toBe("");
  });

  it("caps very long names", () => {
    expect(providerDisplayName({ full_name: "x".repeat(200) })).toHaveLength(80);
  });
});
