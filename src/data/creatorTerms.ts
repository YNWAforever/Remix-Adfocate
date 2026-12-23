import type { LocalizedText } from "./legacyAdfocateContent";

/**
 * How soon rewards are paid once work is verified. Set by Willy, 2026-12-23. Also a clause in the
 * Terms (legalContent.ts): if this changes, bump LEGAL_VERSIONS.terms so creators accept the new wording. */
export const REWARD_TIMING: LocalizedText = { en: "within 1 week", zh: "1 星期內" };
