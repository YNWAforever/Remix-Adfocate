import { sectionLimit } from "./draftEdit.js";
import type { StudioSection, StudioSource } from "./types";

export const sourceExcerptLimit = 8;

/** Keep each excerpt and its citation together. Eight 160-character titles and
 * 300-unit previews can span two editor sections, even with plain text. */
export function sourceExcerpts(sources: readonly StudioSource[]): Omit<StudioSection, "id">[] {
  const sections: Omit<StudioSection, "id">[] = [];
  for (const source of sources.slice(0, sourceExcerptLimit)) {
    const preview = source.content.slice(0, 300).replace(/[\uD800-\uDBFF]$/, "");
    const text = `${source.title}：${preview}`;
    const last = sections.at(-1);
    if (last && last.text.length + 2 + text.length <= sectionLimit) {
      last.text += "\n\n" + text;
      last.sourceIds.push(source.id);
    } else {
      sections.push({ text, sourceIds: [source.id] });
    }
  }
  return sections;
}
