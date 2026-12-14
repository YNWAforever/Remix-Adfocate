import type { BrandProfile } from "./brand";

const MAX_TERMS = 20;
const MAX_TERM_LENGTH = 80;

function phrases(value: string) {
  return value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
}

// Only creator-authored brand phrases are protected. Voice and audience notes
// are instructions, not substrings that must survive every edit.
export function brandTerms(profile: BrandProfile | undefined) {
  if (!profile) return [];
  const terms = [
    ...phrases(profile.name),
    ...phrases(profile.platforms),
    ...phrases(profile.guidelines),
    ...(profile.memoryEnabled ? profile.memories.flatMap(phrases) : []),
  ];
  return [...new Set(terms)]
    .filter(term => term.length <= MAX_TERM_LENGTH)
    .slice(0, MAX_TERMS);
}

export function missingBrandTerms(original: string, wording: string, terms: string[]) {
  const present = terms.filter(term => original.includes(term));
  return present.filter(term => !wording.includes(term));
}
