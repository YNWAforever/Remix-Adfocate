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

/** Tab-scoped so a draft cannot outlive a closed tab or reach another user. */
export function readBriefDraft(key: string, revision: number): CachedBriefDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<CachedBriefDraft>;
    if (parsed?.revision !== revision || !Array.isArray(parsed.sections) ||
      parsed.sections.length > MAX_SECTIONS || !parsed.sections.every(validSection)) return;
    return { revision, sections: parsed.sections, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "" };
  } catch { return; }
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
