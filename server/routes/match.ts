import { Hono } from "hono";
import type { Env } from "../app.js";
import { makeUserClient } from "../lib/supabase.js";
import { countTerminal, reliabilityFor, brandSafetyFor, contentFor } from "../lib/passport.js";
import { filterCandidates, scoreMissions, rankMissions, type MatchMission, type MatchCreator } from "../lib/missionMatch.js";
import { enhanceRationales } from "../lib/llm.js";
import { MISSION_LIST_SELECT, serializeMission } from "../lib/missionDecision.js";
import { dbError } from "../lib/httpErrors.js";
import { englishCopy, requestLang, withEnglish } from "../lib/localizedNames.js";

export const matchRoutes = new Hono<Env>();

/** GET /api/match — the "今日整乜好？" Mission Matcher. Deterministically ranks the workspace's
 *  open, joinable missions for the caller (category / reward / urgency / readiness / level-fit),
 *  then best-effort polishes each rationale via the AI Gateway (template fallback). RLS scopes
 *  every read to the caller. */
matchRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.get("workspaceId");
  const supabase = makeUserClient(c.get("jwt"));
  const now = new Date();

  // Independent reads — fire concurrently to trim request latency (the LLM polish below adds its own).
  const [{ data: creator, error: cErr }, { data: subs, error: sErr }, { data: missions, error: mErr }, { data: verifiedHandles, error: verificationError }] =
    await Promise.all([
      supabase.from("creators").select("level, categories").eq("id", userId).single(),
      supabase
        .from("mission_submissions")
        .select("mission_id, status, quality_rating")
        .eq("creator_id", userId)
        .eq("workspace_id", workspaceId),
      supabase
        .from("missions")
        .select(MISSION_LIST_SELECT)
        .eq("workspace_id", workspaceId)
        .eq("status", "active")
        .eq("access_type", "open"),
      supabase.from("creator_social_accounts").select("id").eq("creator_id",userId).eq("owner_verified",true).limit(1),
    ]);
  if (cErr) return dbError(c, cErr, "db_error", 500);
  if (sErr) return dbError(c, sErr, "db_error", 500);
  if (mErr) return dbError(c, mErr, "db_error", 500);
  if (verificationError) return dbError(c, verificationError, "db_error", 500);

  // Live readiness from the caller's own submissions (single source of truth — reuse passport fns).
  const statuses = (subs ?? []).map((s) => s.status as string);
  const counts = countTerminal(statuses);
  const ratings = (subs ?? [])
    .filter((s) => s.status === "approved" && s.quality_rating != null)
    .map((s) => s.quality_rating as number);
  const creatorInput: MatchCreator = {
    level: creator.level as string,
    isTrusted: Boolean(verifiedHandles?.length),
    categories: ((creator.categories as string[] | null) ?? []),
    reliability: reliabilityFor(counts),
    brandSafety: brandSafetyFor(counts),
    content: contentFor(ratings),
  };

  const english = requestLang(c) === "en" ? await englishCopy(supabase, "missions", "id", (missions ?? []).map((m) => m.id)) : new Map();
  const named = (missions ?? []).map((m) => withEnglish(m, "missions", english.get(m.id)));
  const engaged = new Set((subs ?? []).map((s) => s.mission_id as string));
  const today = now.toISOString().slice(0, 10);
  const candidates = filterCandidates(named as MatchMission[], engaged, today);
  const lang = requestLang(c);
  const ranked = rankMissions(scoreMissions(creatorInput, candidates, now, lang));

  // Best-effort LLM polish of the top rationales (cap at 8 to bound latency/cost; positions 9+
  // keep their template). Any failure → templates kept. The polish writes Chinese, so English
  // readers keep the English templates.
  const enhanced = lang === "en" ? null : await enhanceRationales(
    ranked.slice(0, 8).map((m) => ({ id: m.id, title: m.title, category: m.category, rationale: m.rationale, locked: m.locked })),
  );
  const matches = ranked.map((m) => ({ ...serializeMission(m), rationale: enhanced?.[m.id] ?? m.rationale }));

  return c.json({ matches });
});
