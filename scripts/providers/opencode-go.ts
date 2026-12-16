import { openCodeGoProviderFromEnv } from "../../server/lib/assistant/openCodeGoProvider";

/** Explicit module for `npm run studio:plan-shadow -- --provider ...` style evaluations. */
export function createSkillPlanProvider() {
  return openCodeGoProviderFromEnv();
}
