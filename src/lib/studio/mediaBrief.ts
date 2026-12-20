/** Editable media briefs. Provider output never controls scope, price or dispatch. */
export const MEDIA_ACTIONS = ["generate_image", "generate_video", "edit_video"] as const;
export type MediaAction = (typeof MEDIA_ACTIONS)[number];
export type MediaLocale = "zh-HK" | "en-HK";
export type MediaAspectRatio = "1:1" | "4:5" | "16:9" | "9:16";
export type MediaDisclosure = "ai_generated" | "paid_partnership" | "simulated_scene";
export type MediaReferenceAsset = Readonly<{
  id: string;
  kind: "image" | "video";
  role: "reference" | "edit_source";
  privateStorageRef: string;
  rights: "creator_owned" | "licensed";
  rightsReference: string;
}>;
export type ConfirmedMediaGuidance = Readonly<{ brand: string | null; campaign: string | null; style: string | null }>;
export type MediaBrief = Readonly<{
  action: MediaAction;
  prompt: string;
  locale: MediaLocale;
  aspectRatio: MediaAspectRatio;
  durationSeconds: number | null;
  references: readonly MediaReferenceAsset[];
  confirmedGuidance: ConfirmedMediaGuidance;
  disclosures: readonly MediaDisclosure[];
  idempotencyKey: string;
  maxCredits: number;
}>;
export type MediaBriefErrorCode = "invalid_brief" | "invalid_action" | "invalid_prompt" | "invalid_locale" | "invalid_aspect_ratio" | "invalid_duration" | "invalid_references" | "invalid_guidance" | "invalid_disclosures" | "invalid_idempotency_key" | "invalid_credit_ceiling";
export type MediaBriefResult = Readonly<{ ok: true; brief: MediaBrief } | { ok: false; code: MediaBriefErrorCode }>;

const LOCALES: readonly MediaLocale[] = ["zh-HK", "en-HK"];
const IMAGE_RATIOS: readonly MediaAspectRatio[] = ["1:1", "4:5", "16:9", "9:16"];
const VIDEO_RATIOS: readonly MediaAspectRatio[] = ["1:1", "16:9", "9:16"];
const DISCLOSURES: readonly MediaDisclosure[] = ["ai_generated", "paid_partnership", "simulated_scene"];
const STORAGE_REF = /^private:\/\/[a-z0-9][a-z0-9/_.-]{2,180}$/;
const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const IDEMPOTENCY = /^[a-zA-Z0-9_-]{8,128}$/;
const MAX_REFERENCES = 4;
const MAX_CREDITS = 10_000;

type Row = Record<string, unknown>;
function row(value: unknown): Row | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : null; }
function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const visible = value.normalize("NFC").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(visible).slice(0, max).join("").trim();
}
function fail(code: MediaBriefErrorCode): MediaBriefResult { return { ok: false, code }; }

/** Normalizes an untrusted draft and derives mandatory AI provenance. */
export function normalizeMediaBrief(input: unknown): MediaBriefResult {
  const value = row(input);
  if (!value) return fail("invalid_brief");
  if (typeof value.action !== "string" || !MEDIA_ACTIONS.includes(value.action as MediaAction)) return fail("invalid_action");
  const action = value.action as MediaAction;
  const prompt = clean(value.prompt, 2000);
  if (!prompt) return fail("invalid_prompt");
  if (typeof value.locale !== "string" || !LOCALES.includes(value.locale as MediaLocale)) return fail("invalid_locale");
  const locale = value.locale as MediaLocale;
  const isImage = action === "generate_image";
  const ratios = isImage ? IMAGE_RATIOS : VIDEO_RATIOS;
  if (typeof value.aspectRatio !== "string" || !ratios.includes(value.aspectRatio as MediaAspectRatio)) return fail("invalid_aspect_ratio");
  const aspectRatio = value.aspectRatio as MediaAspectRatio;
  if (isImage) {
    if (value.durationSeconds !== undefined && value.durationSeconds !== null) return fail("invalid_duration");
  } else if (action === "generate_video") {
    if (typeof value.durationSeconds !== "number" || !Number.isInteger(value.durationSeconds) || value.durationSeconds < 1 || value.durationSeconds > 60) return fail("invalid_duration");
  } else if (value.durationSeconds !== undefined && value.durationSeconds !== null &&
    (typeof value.durationSeconds !== "number" || !Number.isInteger(value.durationSeconds) || value.durationSeconds < 1 || value.durationSeconds > 60)) return fail("invalid_duration");
  const durationSeconds = isImage ? null : value.durationSeconds === undefined || value.durationSeconds === null ? null : value.durationSeconds as number;

  if (value.references !== undefined && !Array.isArray(value.references)) return fail("invalid_references");
  const rawReferences = Array.isArray(value.references) ? value.references.slice(0, MAX_REFERENCES + 1) : [];
  if (rawReferences.length > MAX_REFERENCES) return fail("invalid_references");
  const references: MediaReferenceAsset[] = [];
  for (const raw of rawReferences) {
    const asset = row(raw);
    if (!asset || typeof asset.id !== "string" || !SAFE_ID.test(asset.id) || references.some(existing => existing.id === asset.id)) return fail("invalid_references");
    if (asset.kind !== "image" && asset.kind !== "video") return fail("invalid_references");
    if (asset.role !== "reference" && asset.role !== "edit_source") return fail("invalid_references");
    if (asset.role === "edit_source" && asset.kind !== "video") return fail("invalid_references");
    if (typeof asset.privateStorageRef !== "string" || !STORAGE_REF.test(asset.privateStorageRef)) return fail("invalid_references");
    if (asset.rights !== "creator_owned" && asset.rights !== "licensed") return fail("invalid_references");
    const rightsReference = clean(asset.rightsReference, 160);
    if (!rightsReference) return fail("invalid_references");
    references.push({ id: asset.id, kind: asset.kind, role: asset.role, privateStorageRef: asset.privateStorageRef, rights: asset.rights, rightsReference });
  }
  const sources = references.filter(asset => asset.role === "edit_source");
  if (action === "edit_video" ? sources.length !== 1 : sources.length !== 0) return fail("invalid_references");

  const rawGuidance = value.confirmedGuidance === undefined ? {} : row(value.confirmedGuidance);
  if (!rawGuidance || (value.confirmedGuidance !== undefined && !rawGuidance)) return fail("invalid_guidance");
  const guidanceField = (key: "brand" | "campaign" | "style"): string | null => clean(rawGuidance[key], 300) || null;
  const confirmedGuidance: ConfirmedMediaGuidance = { brand: guidanceField("brand"), campaign: guidanceField("campaign"), style: guidanceField("style") };

  if (value.disclosures !== undefined && !Array.isArray(value.disclosures)) return fail("invalid_disclosures");
  const disclosures = new Set<MediaDisclosure>(["ai_generated"]);
  for (const entry of Array.isArray(value.disclosures) ? value.disclosures : []) {
    if (typeof entry !== "string" || !DISCLOSURES.includes(entry as MediaDisclosure)) return fail("invalid_disclosures");
    disclosures.add(entry as MediaDisclosure);
  }
  if (typeof value.idempotencyKey !== "string" || !IDEMPOTENCY.test(value.idempotencyKey)) return fail("invalid_idempotency_key");
  if (typeof value.maxCredits !== "number" || !Number.isInteger(value.maxCredits) || value.maxCredits < 1 || value.maxCredits > MAX_CREDITS) return fail("invalid_credit_ceiling");

  return { ok: true, brief: {
    action, prompt, locale, aspectRatio, durationSeconds, references, confirmedGuidance,
    disclosures: DISCLOSURES.filter(entry => disclosures.has(entry)), idempotencyKey: value.idempotencyKey, maxCredits: value.maxCredits,
  } };
}
