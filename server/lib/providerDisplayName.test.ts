import { describe, expect, it } from "vitest";
import { providerDisplayName } from "./providerDisplayName";
import { PROFILE_LIMITS, profileInputError } from "./profileInput";

describe("providerDisplayName", () => {
  it("uses the provider's full name, then its name", () => {
    expect(providerDisplayName({ full_name: "  Chan  Tai Man ", name: "Tai Man" })).toBe("Chan Tai Man");
    expect(providerDisplayName({ name: "Tai Man" })).toBe("Tai Man");
  });

  it("returns nothing for missing, blank or non-text values", () => {
    for (const m of [undefined, null, {}, { full_name: "   " }, { name: 42 }]) expect(providerDisplayName(m)).toBe("");
  });

  it("caps names at the profile limit so later profile saves still validate", () => {
    const capped = providerDisplayName({ full_name: "x".repeat(200) });
    expect(capped).toHaveLength(PROFILE_LIMITS.displayName);
    expect(profileInputError({ display_name: capped })).toBeNull();
    const chinese = providerDisplayName({ full_name: "陳".repeat(100) });
    expect([...chinese]).toHaveLength(PROFILE_LIMITS.displayName);
    expect(profileInputError({ display_name: chinese })).toBeNull();
  });
});
