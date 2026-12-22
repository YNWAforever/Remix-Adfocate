import type { StudioBrief, StudioSection, StudioSource } from "./types";

/** Inspect against current lineage, never the permissions captured at save time. */
export function inspectSavedBrief(brief: StudioBrief, threadId: string, sources: StudioSource[]) {
  const unavailable = new Set<string>();
  const validSections = brief.sections.length > 0 && brief.sections.length <= 12
    && new Set(brief.sections.map(s => s.id)).size === brief.sections.length
    && brief.sections.every(s => s.id.trim() && s.text.trim() && s.text.length <= 3000);
  const sections = brief.sections.map(section => {
    const usable = section.sourceIds.every(id => {
      const matches = sources.filter(source => source.id === id);
      const valid = matches.length === 1 && matches[0].thread_id === threadId && !matches[0].revoked_at;
      if (!valid) unavailable.add(id);
      return valid;
    });
    return { id: section.id, text: brief.thread_id === threadId && usable ? section.text : null, sourceIds: [...section.sourceIds] };
  });
  return { copyable: brief.thread_id === threadId && validSections && unavailable.size === 0, unavailableSourceIds: [...unavailable], sections };
}

export function copySavedBrief(brief: StudioBrief, threadId: string, sources: StudioSource[], newId: () => string): StudioSection[] {
  if (!inspectSavedBrief(brief, threadId, sources).copyable) throw new Error("BRIEF_UNAVAILABLE");
  const used = new Set(brief.sections.map(s => s.id));
  return brief.sections.map(section => {
    const id = newId();
    if (!id.trim() || used.has(id)) throw new Error("BRIEF_UNAVAILABLE");
    used.add(id);
    return { ...section, id, sourceIds: [...section.sourceIds] };
  });
}

export type BriefComparison = {
  added: StudioSection[];
  removed: StudioSection[];
  changed: Array<{ before: StudioSection; after: StudioSection }>;
  moved: StudioSection[];
  identical: boolean;
};

/** Compares two saved briefs by stable section id. Text and source links count as content. */
export function compareBriefSections(previous: readonly StudioSection[], current: readonly StudioSection[]): BriefComparison {
  const before = new Map(previous.map((section, index) => [section.id, { section, index }]));
  const after = new Map(current.map((section, index) => [section.id, { section, index }]));
  const added = current.filter(section => !before.has(section.id));
  const removed = previous.filter(section => !after.has(section.id));
  const changed = current.flatMap(section => {
    const prior = before.get(section.id);
    if (!prior) return [];
    const contentChanged = prior.section.text !== section.text ||
      prior.section.sourceIds.join("\u0000") !== section.sourceIds.join("\u0000");
    return contentChanged ? [{ before: prior.section, after: section }] : [];
  });
  const moved = current.filter(section => {
    const prior = before.get(section.id);
    return Boolean(prior) && prior!.index !== after.get(section.id)!.index &&
      prior!.section.text === section.text &&
      prior!.section.sourceIds.join("\u0000") === section.sourceIds.join("\u0000");
  });
  return { added, removed, changed, moved, identical: !added.length && !removed.length && !changed.length && !moved.length };
}
