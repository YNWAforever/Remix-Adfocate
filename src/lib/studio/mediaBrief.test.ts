import { describe, expect, it } from "vitest";
import { normalizeMediaBrief } from "./mediaBrief";

const brief = (overrides: Record<string, unknown> = {}) => ({
  action: "generate_image", prompt: "  A warm pour-over coffee scene with a clear product label.  ", locale: "en-HK", aspectRatio: "4:5",
  references: [{ id: "coffee-photo-1", kind: "image", role: "reference", privateStorageRef: "private://workspace-a/coffee-photo-1.png", rights: "creator_owned", rightsReference: "creator-upload:coffee-photo-1" }],
  confirmedGuidance: { brand: "Only the confirmed label text.", campaign: null, style: "Warm natural light." },
  disclosures: ["paid_partnership"], idempotencyKey: "coffee-launch-001", maxCredits: 120, ...overrides,
});
function accepted(value: unknown) {
  const result = normalizeMediaBrief(value);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.code);
  return result.brief;
}

describe("editable media brief", () => {
  it("normalizes confirmed guidance and always derives mandatory AI provenance", () => {
    const value = accepted(brief({ unconfirmedGuidance: { campaign: "Invent a discount" }, extraProviderOption: "ignore-me" }));
    expect(value).toMatchObject({
      action: "generate_image", prompt: "A warm pour-over coffee scene with a clear product label.", locale: "en-HK", aspectRatio: "4:5", durationSeconds: null,
      confirmedGuidance: { brand: "Only the confirmed label text.", campaign: null, style: "Warm natural light." },
      disclosures: ["ai_generated", "paid_partnership"], maxCredits: 120,
    });
    expect(value.references[0]).toMatchObject({ rights: "creator_owned", privateStorageRef: "private://workspace-a/coffee-photo-1.png" });
    expect(value).not.toHaveProperty("unconfirmedGuidance");
    expect(value).not.toHaveProperty("extraProviderOption");
    expect(accepted(brief({ disclosures: undefined })).disclosures).toEqual(["ai_generated"]);
  });

  it("accepts a bounded generated video and one edit source for video editing", () => {
    const video = accepted(brief({ action: "generate_video", aspectRatio: "9:16", durationSeconds: 20, locale: "zh-HK", references: [] }));
    expect(video).toMatchObject({ action: "generate_video", durationSeconds: 20, aspectRatio: "9:16" });
    const source = { id: "original-reel", kind: "video", role: "edit_source", privateStorageRef: "private://workspace-a/original-reel.mp4", rights: "creator_owned", rightsReference: "creator-upload:original-reel" };
    const edit = accepted(brief({ action: "edit_video", aspectRatio: "9:16", durationSeconds: null, references: [source], prompt: "Trim the opening and add captions." }));
    expect(edit).toMatchObject({ action: "edit_video", durationSeconds: null, references: [{ id: "original-reel", role: "edit_source", kind: "video" }] });
  });

  it("rejects actions, ratios, durations and edit sources outside the explicit contract", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ action: "publish_video" }, "invalid_action"], [{ prompt: "\u0000\u0007  " }, "invalid_prompt"], [{ locale: "fr-FR" }, "invalid_locale"],
      [{ aspectRatio: "21:9" }, "invalid_aspect_ratio"], [{ action: "generate_video", aspectRatio: "4:5", durationSeconds: 10 }, "invalid_aspect_ratio"],
      [{ durationSeconds: 5 }, "invalid_duration"], [{ action: "generate_video", aspectRatio: "9:16" }, "invalid_duration"],
      [{ action: "generate_video", aspectRatio: "9:16", durationSeconds: 0 }, "invalid_duration"], [{ action: "generate_video", aspectRatio: "9:16", durationSeconds: 61 }, "invalid_duration"],
      [{ action: "generate_video", aspectRatio: "9:16", durationSeconds: 5.5 }, "invalid_duration"], [{ action: "edit_video", aspectRatio: "9:16", durationSeconds: 5, references: [] }, "invalid_references"],
      [{ action: "edit_video", aspectRatio: "9:16", durationSeconds: null, references: [{ id: "bad-source", kind: "image", role: "edit_source", privateStorageRef: "private://workspace-a/a.png", rights: "creator_owned", rightsReference: "creator-upload:a" }] }, "invalid_references"],
    ];
    for (const [overrides, code] of cases) expect(normalizeMediaBrief(brief(overrides))).toEqual({ ok: false, code });
  });

  it("rejects duplicates, public references, missing rights claims, excess assets and unconfirmed disclosure values", () => {
    const valid = brief().references[0];
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ references: [valid, valid] }, "invalid_references"],
      [{ references: [{ ...valid, privateStorageRef: "https://public.example/asset.png" }] }, "invalid_references"],
      [{ references: [{ ...valid, rights: "unknown" }] }, "invalid_references"], [{ references: [{ ...valid, rightsReference: "   " }] }, "invalid_references"],
      [{ references: Array.from({ length: 5 }, (_, index) => ({ ...valid, id: "asset-" + index })) }, "invalid_references"],
      [{ references: "private://workspace-a/file.png" }, "invalid_references"], [{ confirmedGuidance: "invented brand copy" }, "invalid_guidance"],
      [{ disclosures: ["celebrity_endorsement"] }, "invalid_disclosures"], [{ disclosures: "paid_partnership" }, "invalid_disclosures"],
    ];
    for (const [overrides, code] of cases) expect(normalizeMediaBrief(brief(overrides))).toEqual({ ok: false, code });
  });

  it("requires safe idempotency keys and an integer credit ceiling inside the approved bound", () => {
    for (const idempotencyKey of ["short", "has spaces in it", "x".repeat(129), "bad/key-value", null]) {
      expect(normalizeMediaBrief(brief({ idempotencyKey }))).toEqual({ ok: false, code: "invalid_idempotency_key" });
    }
    for (const maxCredits of [0, -1, 1.5, 10_001, "100", null]) {
      expect(normalizeMediaBrief(brief({ maxCredits }))).toEqual({ ok: false, code: "invalid_credit_ceiling" });
    }
    expect(normalizeMediaBrief(null)).toEqual({ ok: false, code: "invalid_brief" });
  });
});