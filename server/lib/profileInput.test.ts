import { describe, expect, it } from "vitest";
import { parseOnboardingSocialInput, profileInputError } from "./profileInput";

describe("profileInputError", () => {
  it("accepts normal Chinese/English profiles and partial patches", () => {
    expect(profileInputError({ display_name: "陳大文 Tai Man 🌸" })).toBeNull();
    expect(profileInputError({ categories: ["beauty", "food"], social_handles: [{ platform: "instagram", handle: "taiman" }] })).toBeNull();
    expect(profileInputError({ display_name: "長".repeat(60) })).toBeNull();
    expect(profileInputError({})).toBeNull();
  });

  it("rejects oversized or wrongly typed fields", () => {
    expect(profileInputError({ display_name: "長".repeat(61) })).toBe("display_name");
    expect(profileInputError({ display_name: 42 })).toBe("display_name");
    expect(profileInputError({ categories: "beauty" })).toBe("categories");
    expect(profileInputError({ categories: new Array(21).fill("x") })).toBe("categories");
    expect(profileInputError({ social_handles: [{ handle: "x".repeat(1000) }] })).toBe("social_handles");
    expect(profileInputError({ social_handles: [{ platform: "instagram", handle: "x".repeat(101) }] })).toBe("social_handles");
    expect(profileInputError({ social_handles: [{ platform: 42, handle: "@me" }] })).toBe("social_handles");
    expect(profileInputError({ social_handles: [{ platform: "instagram", handle: "@me", verified: "yes" }] })).toBe("social_handles");
    expect(profileInputError({ social_handles: [{ platform: "instagram", handle: "@me", followers: -1 }] })).toBe("social_handles");
    expect(profileInputError({ avatar_url: "javascript:alert(1)" })).toBe("avatar_url");
    expect(profileInputError({ step: 6 })).toBe("step");
    expect(profileInputError({ step: "3" })).toBe("step");
  });
});

describe("parseOnboardingSocialInput", () => {
  it("trims a valid handle and optional follower count", () => {
    expect(parseOnboardingSocialInput({ platform: " Threads ", handle: " @creator ", followers: 1200 }))
      .toEqual({ ok: true, value: { platform: "Threads", handle: "@creator", followers: 1200 } });
  });

  it.each([
    [null, "platform"],
    [{ platform: 42, handle: "@creator" }, "platform"],
    [{ platform: "x".repeat(41), handle: "@creator" }, "platform"],
    [{ platform: "instagram", handle: {} }, "handle"],
    [{ platform: "instagram", handle: "x".repeat(101) }, "handle"],
    [{ platform: "instagram", handle: "@creator", followers: -1 }, "followers"],
    [{ platform: "instagram", handle: "@creator", followers: 1.5 }, "followers"],
  ])("rejects malformed or oversized input %#", (body, field) => {
    expect(parseOnboardingSocialInput(body)).toEqual({ ok: false, field });
  });
});

it("rejects null for the non-nullable list columns but lets nullable fields clear", () => {
  expect(profileInputError({ categories: null })).toBe("categories");
  expect(profileInputError({ social_handles: null })).toBe("social_handles");
  expect(profileInputError({ categories: [], social_handles: [], display_name: null, avatar_url: null })).toBeNull();
});
