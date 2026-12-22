import type { StudioSection } from "./types";

export type CachedBriefDraft = {
  revision: number;
  sections: StudioSection[];
  savedAt: string;
};

const PREFIX = "studio.briefDraft.";
const COMPOSER_PREFIX = "studio.composerDraft.";
const MAX_SECTIONS = 12;
const MAX_SECTION_CHARS = 3000;
const MAX_COMPOSER_CHARS = 4000;

export function briefDraftKey(workspace: string, owner: string, threadId: string) {
  return `${PREFIX}${workspace}.${owner}.${threadId}`;
}

export function composerDraftKey(workspace: string, owner: string, threadId: string) {
  return `${COMPOSER_PREFIX}${workspace}.${owner}.${threadId}`;
}

/** Tab-scoped unsent chat note. Restored only for the same signed-in owner and thread. */
export function readComposerDraft(key: string): string | undefined {
  try {
    const text = sessionStorage.getItem(key);
    return text && text.trim() && text.length <= MAX_COMPOSER_CHARS ? text : undefined;
  } catch { return; }
}

export function writeComposerDraft(key: string, text: string) {
  try {
    if (!text.trim() || text.length > MAX_COMPOSER_CHARS) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, text);
  } catch { /* tab storage may be unavailable */ }
}

export function clearComposerDraft(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* tab storage may be unavailable */ }
}

function validSection(value: unknown): value is StudioSection {
  if (!value || typeof value !== "object") return false;
  const section = value as Record<string, unknown>;
  return typeof section.id === "string" && Boolean(section.id) && typeof section.text === "string" &&
    (section.text as string).length <= MAX_SECTION_CHARS &&
    Array.isArray(section.sourceIds) && (section.sourceIds as unknown[]).length <= 100 &&
    (section.sourceIds as unknown[]).every(id => typeof id === "string");
}

/** Validates cached shape only. Callers decide whether this revision is safe to restore. */
export function readCachedBriefDraft(key: string): CachedBriefDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<CachedBriefDraft>;
    if (!parsed || typeof parsed !== "object" || !Number.isInteger(parsed.revision) ||
      parsed.revision! < 0 || parsed.revision! > 1_000_000 || !Array.isArray(parsed.sections) ||
      parsed.sections.length > MAX_SECTIONS || !parsed.sections.every(validSection) ||
      new Set(parsed.sections.map(section => section.id)).size !== parsed.sections.length) return;
    return { revision: parsed.revision!, sections: parsed.sections, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "" };
  } catch { return; }
}

/** Tab-scoped so an older draft cannot silently overwrite a newer saved revision. */
export function readBriefDraft(key: string, revision: number): CachedBriefDraft | undefined {
  const draft = readCachedBriefDraft(key);
  return draft?.revision === revision ? draft : undefined;
}

export function writeBriefDraft(key: string, revision: number, sections: StudioSection[]) {
  try {
    const value: CachedBriefDraft = { revision, sections, savedAt: new Date().toISOString() };
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* tab storage may be unavailable */ }
}

export function clearBriefDraft(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* tab storage may be unavailable */ }
}
