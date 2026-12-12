import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudioThread } from "../../../src/lib/studio/types.js";

// The profile table is proposed separately from the current Studio schema.
// Permission failures, malformed rows and temporary failures must stay errors.
export function missingBrandTable(error: { message: string; code?: string }): boolean {
  return (error.code === "42P01" || error.code === "PGRST205") &&
    /\bstudio_brand_profiles\b/i.test(error.message);
}

export function missingBrandColumn(error: { message: string; code?: string }): boolean {
  return error.code === "42703" && /\bbrand_id\b/i.test(error.message);
}

/** Read one owned row on either schema. Only these fields leave this function.
 * A missing brand_id means the older schema. An explicit null is the personal
 * brand and must still use brand-scoped history and preferences. */
export async function readOwnedThread(
  store: Pick<SupabaseClient, "from">, creator: string, workspace: string,
  key: "id" | "conversation_id", value: string,
) {
  const { data, error } = await store.from("studio_threads").select("*")
    .eq(key, value).eq("creator_id", creator).eq("workspace_id", workspace).maybeSingle();
  if (error || !data) return { data: null, error };
  const { id, title, initial_prompt, topic, mission_id, conversation_id, revision, created_at, brand_id } = data;
  const thread: StudioThread = { id, title, initial_prompt, topic, mission_id, conversation_id, revision, created_at, brand_id };
  return { data: thread, error: null };
}
