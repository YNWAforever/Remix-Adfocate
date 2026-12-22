import type { StudioSection, StudioSource } from "./types";

export type StudioDraftPane = "chat" | "brief";
export type StudioDraftScope = Readonly<{ workspace: string; owner: string; brandId: string | null }>;
export type LastStudioWork = StudioDraftScope & Readonly<{
  threadId: string;
  pane: StudioDraftPane;
  savedAt: string;
}>;

const PREFIX = "studio.lastWork.";
const THREAD_ID = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;
const PANES: readonly StudioDraftPane[] = ["chat", "brief"];

/** Pointer only. Draft text stays under its existing workspace, owner and thread key. */
export function lastWorkKey(scope: StudioDraftScope): string {
  const brand = scope.brandId === null ? "personal" : "brand." + encodeURIComponent(scope.brandId);
  return PREFIX + encodeURIComponent(scope.workspace) + "." + encodeURIComponent(scope.owner) + "." + brand;
}

function matchesScope(value: Record<string, unknown>, scope: StudioDraftScope): boolean {
  return value.workspace === scope.workspace && value.owner === scope.owner && value.brandId === scope.brandId;
}

export function readLastWork(scope: StudioDraftScope): LastStudioWork | null {
  if (!scope.workspace || !scope.owner) return null;
  try {
    const raw = sessionStorage.getItem(lastWorkKey(scope));
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== "object" || value.version !== 1 || !matchesScope(value, scope) ||
      typeof value.threadId !== "string" || !THREAD_ID.test(value.threadId) ||
      !PANES.includes(value.pane as StudioDraftPane) || typeof value.savedAt !== "string" ||
      Number.isNaN(Date.parse(value.savedAt))) return null;
    return {
      workspace: scope.workspace, owner: scope.owner, brandId: scope.brandId,
      threadId: value.threadId, pane: value.pane as StudioDraftPane, savedAt: value.savedAt,
    };
  } catch { return null; }
}

export function rememberLastWork(scope: StudioDraftScope, threadId: string, pane: StudioDraftPane) {
  if (!scope.workspace || !scope.owner || !THREAD_ID.test(threadId) || !PANES.includes(pane)) return;
  try {
    sessionStorage.setItem(lastWorkKey(scope), JSON.stringify({
      version: 1, ...scope, threadId, pane, savedAt: new Date().toISOString(),
    }));
  } catch { /* tab storage may be unavailable */ }
}

export function forgetLastWork(scope: StudioDraftScope, only?: { threadId: string; pane: StudioDraftPane }) {
  try {
    if (only) {
      const current = readLastWork(scope);
      if (!current || current.threadId !== only.threadId || current.pane !== only.pane) return;
    }
    sessionStorage.removeItem(lastWorkKey(scope));
  } catch { /* tab storage may be unavailable */ }
}

/** Withhold a whole section when any linked source is gone, revoked, foreign or ambiguous. */
export function recoverBriefDraft(
  draft: readonly StudioSection[],
  sources: readonly StudioSource[],
  threadId: string,
): { sections: StudioSection[]; withheld: number } {
  const sections: StudioSection[] = [];
  let withheld = 0;
  for (const section of draft) {
    const usable = section.sourceIds.every(id => {
      const matches = sources.filter(source => source.id === id);
      return matches.length === 1 && matches[0].thread_id === threadId && !matches[0].revoked_at;
    });
    if (!usable) { withheld++; continue; }
    sections.push({ id: section.id, text: section.text, sourceIds: [...section.sourceIds] });
  }
  return { sections, withheld };
}
