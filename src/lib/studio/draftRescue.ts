export const DRAFT_RESCUE_MIN_CHARS = 20;

export type ClearedDraft = Readonly<{
  text: string;
  selectionStart: number;
  selectionEnd: number;
}>;

/** Offer rescue when a creator manually clears a substantial unsent message. */
export function shouldOfferDraftRescue(previous: string, next: string): boolean {
  return next.length === 0 && Array.from(previous.trim()).length >= DRAFT_RESCUE_MIN_CHARS;
}
