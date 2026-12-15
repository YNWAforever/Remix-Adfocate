import type { StudioSection, StudioSource } from "./types";

export type BriefCoachIssueKind = "empty" | "source-unavailable" | "source-private";

export type BriefCoachIssue = {
  kind: BriefCoachIssueKind;
  sectionIds: string[];
  sectionNumbers: number[];
};

/**
 * Surface only deterministic blockers from the current draft.
 * Creative quality and factual verification remain with the creator.
 */
export function briefCoachIssues(
  sections: readonly StudioSection[],
  sources: readonly StudioSource[],
  threadId: string,
): BriefCoachIssue[] {
  const groups: Record<BriefCoachIssueKind, BriefCoachIssue> = {
    empty: { kind: "empty", sectionIds: [], sectionNumbers: [] },
    "source-unavailable": { kind: "source-unavailable", sectionIds: [], sectionNumbers: [] },
    "source-private": { kind: "source-private", sectionIds: [], sectionNumbers: [] },
  };
  sections.forEach((section, index) => {
    if (!section.text.trim()) {
      groups.empty.sectionIds.push(section.id);
      groups.empty.sectionNumbers.push(index + 1);
      return;
    }
    const linked = [...new Set(section.sourceIds)].map(id =>
      sources.find(source => source.id === id && source.thread_id === threadId));
    if (linked.some(source => !source || source.revoked_at)) {
      groups["source-unavailable"].sectionIds.push(section.id);
      groups["source-unavailable"].sectionNumbers.push(index + 1);
      return;
    }
    if (linked.some(source => source && !source.shareable)) {
      groups["source-private"].sectionIds.push(section.id);
      groups["source-private"].sectionNumbers.push(index + 1);
    }
  });
  return [groups.empty, groups["source-unavailable"], groups["source-private"]]
    .filter(group => group.sectionIds.length > 0);
}
