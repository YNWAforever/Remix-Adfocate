import { Hono, type Context } from "hono";
import type { Env } from "../app.js";
import { makeUserClient } from "../lib/supabase.js";
import { countTerminal, reliabilityFor, brandSafetyFor, contentFor } from "../lib/passport.js";
import { filterCandidates, scoreMissions, rankMissions, type MatchMission, type MatchCreator } from "../lib/missionMatch.js";
import { enhanceRationales } from "../lib/llm.js";
import { MISSION_LIST_SELECT, serializeMission } from "../lib/missionDecision.js";
import { dbError } from "../lib/httpErrors.js";
import { calendarDay } from "../../src/lib/workspaceCalendar.js";
import { englishCopy, requestLang, withEnglish } from "../lib/localizedNames.js";

export const matchRoutes = new Hono<Env>();

/** Deterministically ranks the workspace's open, joinable missions for the caller (category /
 *  reward / urgency / readiness / level-fit). RLS scopes every read to the caller. Returns the
 *  error response when a read fails. */
async function rankForCaller(c: Context<Env>, lang: "en" | "zh") {
  const userId = c.get("userId");
  const workspaceId = c.get("workspaceId");
  const supabase = makeUserClient(c.get("jwt"));
  const now = new Date();

  // Independent reads — fire concurrently to trim request latency.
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

  // English readers get each mission's English name and description where one is filled in.
  const english = lang === "en" ? await englishCopy(supabase, "missions", "id", (missions ?? []).map((m) => m.id)) : new Map();
  const named = (missions ?? []).map((m) => withEnglish(m, "missions", english.get(m.id)));
  const engaged = new Set((subs ?? []).map((s) => s.mission_id as string));
  // The Hong Kong date is never behind the UTC date the SQL gates use today, so this can only hide a
  // mission slightly early; it never suggests one that joining would refuse.
  const today = calendarDay(now.toISOString())!;
  const candidates = filterCandidates(named as MatchMission[], engaged, today);
  return rankMissions(scoreMissions(creatorInput, candidates, now, lang));
}

/** GET /api/match — the "今日整乜好？" Mission Matcher, with template rationales. Never waits for the AI. */
matchRoutes.get("/", async (c) => {
  const ranked = await rankForCaller(c, requestLang(c));
  if (ranked instanceof Response) return ranked;
  return c.json({ matches: ranked.map((m) => ({ ...serializeMission(m), rationale: m.rationale })) });
});

/** GET /api/match/rationales — best-effort AI wording by mission id, for the page to swap in once the
 *  list is showing. Covers the top 8 to bound cost; anything missing keeps its template. The AI
 *  writes Chinese, so English readers don't ask for it. Each rewrite carries the reason it was made
 *  from: this ranks afresh, so a mission or level may have changed since the page's list. */
matchRoutes.get("/rationales", async (c) => {
  const ranked = await rankForCaller(c, "zh");
  if (ranked instanceof Response) return ranked;
  const top = ranked.slice(0, 8);
  const enhanced = await enhanceRationales(
    top.map((m) => ({ id: m.id, title: m.title, category: m.category, rationale: m.rationale, locked: m.locked })),
  );
  return c.json({
    rationales: Object.fromEntries(
      top.flatMap((m) => enhanced?.[m.id] ? [[m.id, { source: m.rationale, text: enhanced[m.id] }]] : []),
    ),
  });
});
