import { Hono } from "hono";
import type { Env } from "../app.js";
import { makeUserClient, serviceClient } from "../lib/supabase.js";
import { sourceInput } from "../../src/lib/studio/policy.js";
import { dbError } from "../lib/httpErrors.js";
import { authorizeStudioCommand, redactRevokedIntegrationOutputs } from "../lib/integrations/evidence.js";
import { answerFingerprint, readToolTraces } from "../lib/studio/toolTraces.js";
import { IntegrationError } from "../lib/integrations/policy.js";
import { parseBrandProfile } from "../../src/lib/studio/brand.js";
import { missingBrandColumn, missingBrandTable, readOwnedThread } from "../lib/studio/brandSchema.js";
import { loadStudioContext } from "../lib/studio/assistantContext.js";
import { parseStoredPlanReceipt, toStudioPlanReceipt } from "../lib/studio/planReceipt.js";
import { GrowthOverviewUnavailableError, loadCreatorGrowthOverview } from "../lib/studio/growthOverview.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const studioRoutes = new Hono<Env>();
studioRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  if (process.env.STUDIO_THREADS !== "true") return c.json({ code: "studio_disabled", error: "工作室尚未開放" }, 404);
  await next();
});
studioRoutes.get("/brands", async c => {
  const creator = c.get("userId");
  const result = await serviceClient().from("studio_brand_profiles").select("id,profile,revision")
    .eq("creator_id", creator).eq("workspace_id", c.get("workspaceId")).order("id");
  if (result.error && missingBrandTable(result.error)) return c.json({ available: false, brands: [] });
  if (result.error) return dbError(c, result.error, "brands_unavailable", 503);
  return c.json({ brands: result.data.map(brand => ({ ...brand, id: brand.id === creator ? null : brand.id })) });
});
studioRoutes.put("/brands", async c => {
  const creator = c.get("userId");
  const raw = await c.req.text();
  if (raw.length > 48_000) return c.json({ code: "INVALID_INPUT" }, 400);
  let body: { id: unknown; revision: number; profile: unknown };
  try { body = JSON.parse(raw); }
  catch { return c.json({ code: "INVALID_INPUT" }, 400); }
  const profile = parseBrandProfile(body?.profile);
  if (!profile || !Number.isInteger(body.revision) || body.revision < 0 || body.revision > 2147483646 ||
    (body.id !== null && (typeof body.id !== "string" || !uuid.test(body.id) || !profile.name || body.id.toLowerCase() === creator))) {
    return c.json({ code: "INVALID_INPUT" }, 400);
  }
  const result = await serviceClient().rpc("save_studio_brand", {
    p_workspace: c.get("workspaceId"), p_creator: creator, p_brand: body.id ?? creator, p_revision: body.revision, p_profile: profile,
  });
  if (result.error) {
    if (["STALE_BRAND", "BRAND_LIMIT"].includes(result.error.message)) return c.json({ code: result.error.message }, 409);
    return dbError(c, result.error, "brands_unavailable", 503);
  }
  return c.json(result.data);
});
studioRoutes.get("/threads", async c => {
  const page = Math.floor(Math.max(0, Math.min(1000, Number(c.req.query("page")) || 0)));
  const brand = c.req.query("brand");
  if (brand && !uuid.test(brand)) return c.json({ code: "INVALID_INPUT" }, 400);
  const search = (c.req.query("q") ?? "").trim();
  const searchChars = [...search];
  if (searchChars.length > 72 || searchChars.some(char => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  })) return c.json({ code: "INVALID_INPUT" }, 400);
  const titlePattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : "";
  const client = serviceClient(), creator = c.get("userId"), workspace = c.get("workspaceId");
  const query = client.from("studio_threads").select("id,title,topic,mission_id,conversation_id,revision,created_at,brand_id")
    .eq("creator_id", creator).eq("workspace_id", workspace);
  const scoped = brand ? query.eq("brand_id", brand) : query.is("brand_id", null);
  const result = await (titlePattern ? scoped.ilike("title", titlePattern) : scoped)
    .order("created_at", { ascending: false }).order("id").range(page * 30, page * 30 + 29);
  if (result.error && missingBrandColumn(result.error)) {
    if (brand) return c.json({ code: "not_found" }, 404);
    // A migration can finish between the two reads. Reject a mixed result
    // instead of returning any named-brand titles to the personal history.
    const legacyQuery = client.from("studio_threads").select("*")
      .eq("creator_id", creator).eq("workspace_id", workspace);
    const legacy = await (titlePattern ? legacyQuery.ilike("title", titlePattern) : legacyQuery)
      .order("created_at", { ascending: false }).order("id").range(page * 30, page * 30 + 29);
    if (legacy.error) return dbError(c, legacy.error, "studio_unavailable", 503);
    if (legacy.data.some(t => t.brand_id !== undefined)) return c.json({code: "studio_context_changed"}, 409);
    const threads = legacy.data.map(({id,title,topic,mission_id,conversation_id,revision,created_at}) =>
      ({id,title,topic,mission_id,conversation_id,revision,created_at}));
    return c.json({ threads, nextPage: threads.length === 30 ? page + 1 : null });
  }
  if (result.error) return dbError(c, result.error, "studio_unavailable", 503);
  return c.json({ threads: result.data, nextPage: result.data.length === 30 ? page + 1 : null });
});
type LibraryRow = { id: string; title: string; brand_id?: string | null; studio_briefs: { version: number; created_at: string }[] };

function areLibraryRows(rows: unknown): rows is LibraryRow[] {
  return Array.isArray(rows) && rows.every(row => typeof row?.id === "string" && typeof row.title === "string" &&
    Array.isArray(row.studio_briefs) && row.studio_briefs.length === 1 &&
    Number.isInteger(row.studio_briefs[0]?.version) && typeof row.studio_briefs[0]?.created_at === "string");
}

// One listing per conversation. Fetch the actual draft only on selection via
// the existing owner-checked thread endpoint with current source redactions.
studioRoutes.get("/library", async c => {
  const brand = c.req.query("brand");
  if (brand && !uuid.test(brand)) return c.json({ code: "INVALID_INPUT" }, 400);
  const page = Math.max(0, Math.min(1000, Math.floor(Number(c.req.query("page")) || 0)));
  const search = (c.req.query("q") ?? "").trim();
  const searchChars = [...search];
  if (searchChars.length > 72 || searchChars.some(char => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  })) return c.json({ code: "INVALID_INPUT" }, 400);
  const titlePattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : "";
  const client = serviceClient(), creator = c.get("userId"), workspace = c.get("workspaceId");
  const read = async (legacy: boolean) => {
    const columns: string = legacy ? "*,studio_briefs!inner(version,created_at)" : "id,title,brand_id,studio_briefs!inner(version,created_at)";
    const query = client.from("studio_threads").select(columns)
      .eq("creator_id", creator).eq("workspace_id", workspace)
      .eq("studio_briefs.creator_id", creator).eq("studio_briefs.workspace_id", workspace);
    const scoped = legacy ? query : brand ? query.eq("brand_id",brand) : query.is("brand_id",null);
    const filtered = titlePattern ? scoped.ilike("title", titlePattern) : scoped;
    return filtered.order("created_at", {ascending:false}).order("id")
      .order("version", {referencedTable:"studio_briefs", ascending:false})
      .limit(1, {referencedTable:"studio_briefs"}).range(page*30, page*30+30);
  };
  let result = await read(false);
  const legacy = !!result.error && missingBrandColumn(result.error);
  if (legacy) {
    if (brand) return c.json({ code: "not_found" }, 404);
    result = await read(true);
  }
  if (result.error) return dbError(c, result.error, "studio_unavailable", 503);
  const rows: unknown = result.data;
  if (!areLibraryRows(rows)) return c.json({code:"studio_unavailable"},503);
  if (rows.some(row => legacy ? row.brand_id !== undefined : row.brand_id !== (brand ?? null))) {
    return c.json({code:"studio_context_changed"},409);
  }
  const entries = rows.slice(0,30).map(({id,title,studio_briefs:[brief]}) =>
    ({id,title,version:brief.version,savedAt:brief.created_at}));
  return c.json({ entries, nextPage: rows.length > 30 ? page + 1 : null });
});
studioRoutes.get("/threads/:id", async c => {
  const id = c.req.param("id");
  if (!uuid.test(id)) return c.json({ code: "not_found" }, 404);
  const client = serviceClient(), creator = c.get("userId"), workspace = c.get("workspaceId");
  const thread = await readOwnedThread(client, creator, workspace, "id", id);
  if (thread.error) return dbError(c, thread.error, "studio_unavailable", 503);
  if (!thread.data) return c.json({ code: "not_found" }, 404);
  const [sources, briefs, shares, messages] = await Promise.all([
    client.from("studio_sources").select("*").eq("thread_id", id).eq("creator_id", creator).eq("workspace_id", workspace).order("created_at", { ascending: false }).limit(100),
    client.from("studio_briefs").select("id,thread_id,version,sections,created_at").eq("thread_id", id).eq("creator_id", creator).eq("workspace_id", workspace).order("version", { ascending: false }).limit(20),
    client.from("studio_shares").select("id,brief_id,submission_id,work_item_id,section_ids,draft_revision,created_at").eq("thread_id", id).eq("creator_id", creator).eq("workspace_id", workspace).order("created_at", { ascending: false }).limit(20),
    client.from("assistant_messages").select("id,role,content,created_at,request_id").eq("conversation_id", thread.data.conversation_id).order("created_at", { ascending: false }).order("turn_order", { ascending: false }).limit(100),
  ]);
  const error = [sources, briefs, shares, messages].find(result => result.error)?.error;
  if (error) return dbError(c, error, "studio_unavailable", 503);
  const rawMessages = messages.data?.reverse() ?? [];
  const requestIds = [...new Set(rawMessages
    .filter(message => message.role === "assistant" && typeof message.request_id === "string" && uuid.test(message.request_id))
    .map(message => message.request_id as string))];
  const planReceipts = new Map<string, ReturnType<typeof toStudioPlanReceipt>>();
  if (requestIds.length) {
    try {
      const commands = await client.from("studio_commands")
        .select("request_id,result")
        .eq("workspace_id", workspace)
        .eq("creator_id", creator)
        .eq("action", "skill_plan_confirmation")
        .in("request_id", requestIds)
        .limit(100);
      if (!commands.error) {
        for (const row of commands.data ?? []) {
          const receipt = parseStoredPlanReceipt(row.result);
          if (receipt && typeof row.request_id === "string") planReceipts.set(row.request_id, toStudioPlanReceipt(receipt));
        }
      }
    } catch { /* Optional receipt enrichment must not block the thread. */ }
  }
  const traces = await readToolTraces(client, thread.data.conversation_id);
  const withTools = rawMessages.map(message => {
    const visible: Record<string, unknown> = { ...message };
    delete visible.request_id;
    const plan = message.role === "assistant" && typeof message.request_id === "string"
      ? planReceipts.get(message.request_id) : undefined;
    if (message.role !== "assistant" || typeof message.content !== "string") return visible;
    const trace = traces.get(answerFingerprint(message.content));
    return {
      ...visible,
      ...(trace?.tools.length ? { tools: trace.tools, tool_details: trace.details } : {}),
      ...(plan ? { plan } : {}),
    };
  });
  return c.json(redactRevokedIntegrationOutputs({ thread: thread.data, sources: sources.data ?? [], briefs: briefs.data ?? [], shares: shares.data, messages: withTools,
    limits: { sources: 100, versions: 20, messages: 100 } }));
});

studioRoutes.get("/threads/:id/context-version", async c => {
  const id = c.req.param("id");
  if (!uuid.test(id)) return c.json({ code: "not_found" }, 404);
  const client = serviceClient(), creator = c.get("userId"), workspace = c.get("workspaceId");
  const thread = await readOwnedThread(client, creator, workspace, "id", id);
  if (thread.error) return dbError(c, thread.error, "studio_unavailable", 503);
  if (!thread.data) return c.json({ code: "not_found" }, 404);
  try {
    const studio = await loadStudioContext(client, makeUserClient(c.get("jwt")), creator, workspace, thread.data.conversation_id);
    if (!studio) return c.json({ code: "not_found" }, 404);
    return c.json({ thread_id: studio.threadId, context_version: studio.contextVersion });
  } catch {
    return c.json({ code: "studio_context_unavailable", error: "Studio context is unavailable. Your input is retained." }, 503);
  }
});

// Renaming a thread only touches `studio_threads.title`. The command
// revision is deliberately left untouched so in-flight brief and source work
// keeps its existing optimistic lock. Ownership is rechecked in the UPDATE.
studioRoutes.put("/threads/:id/title", async c => {
  const id = c.req.param("id");
  if (!uuid.test(id)) return c.json({ code: "not_found" }, 404);
  const raw = await c.req.text();
  if (raw.length > 2_000) return c.json({ code: "INVALID_INPUT" }, 400);
  let body: { title?: unknown };
  try { body = JSON.parse(raw); }
  catch { return c.json({ code: "INVALID_INPUT" }, 400); }
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const invalid = [...title].some(ch => ch.charCodeAt(0) < 32);
  if (!title || [...title].length > 72 || invalid) {
    return c.json({ code: "INVALID_INPUT" }, 400);
  }
  const client = serviceClient(), creator = c.get("userId"), workspace = c.get("workspaceId");
  const owned = await readOwnedThread(client, creator, workspace, "id", id);
  if (owned.error) return dbError(c, owned.error, "studio_unavailable", 503);
  if (!owned.data) return c.json({ code: "not_found" }, 404);
  const result = await client.from("studio_threads").update({ title })
    .eq("id", id).eq("creator_id", creator).eq("workspace_id", workspace)
    .select("id,title").maybeSingle();
  if (result.error) return dbError(c, result.error, "studio_unavailable", 503);
  if (!result.data) return c.json({ code: "not_found" }, 404);
  return c.json({ id: result.data.id, title: result.data.title });
});
studioRoutes.get("/badges", async c => {
  const result = await serviceClient().from("studio_badges").select("id,badge_key,policy_version,source_event,created_at")
    .eq("creator_id", c.get("userId")).eq("workspace_id", c.get("workspaceId")).order("created_at", { ascending: false });
  if (result.error) return dbError(c, result.error, "studio_unavailable", 503);
  return c.json({ badges: result.data });
});
// Read-only creator guidance. The user-scoped client keeps snapshots and reviews owner-bound.
studioRoutes.get("/growth-overview", async c => {
  try {
    return c.json(await loadCreatorGrowthOverview(makeUserClient(c.get("jwt")), { creatorId: c.get("userId"), workspaceId: c.get("workspaceId") }));
  } catch (error) {
    if (error instanceof GrowthOverviewUnavailableError) return c.json({ code: "growth_overview_unavailable" }, 503);
    throw error;
  }
});
studioRoutes.post("/commands", async c => {
  const raw = await c.req.text();
  if (raw.length > 64_000) return c.json({ code: "INVALID_INPUT", error: "內容太長" }, 400);
  let input: { requestId: string; action: string; payload: Record<string, unknown> };
  try {
    input = JSON.parse(raw);
    if (!uuid.test(input.requestId) || !["create_thread", "add_source", "revoke_source", "save_brief", "share_brief"].includes(input.action) || !input.payload || Array.isArray(input.payload) || typeof input.payload !== "object") throw new Error();
    if (input.action === "add_source") input.payload = { ...input.payload, ...sourceInput(input.payload) };
  } catch { return c.json({ code: "INVALID_INPUT", error: "請檢查內容與來源權限" }, 400); }
  try { await authorizeStudioCommand(serviceClient(), {creatorId:c.get("userId"),workspaceId:c.get("workspaceId")}, input.action, input.payload); }
  catch(error) { const known=error instanceof IntegrationError?error:new IntegrationError("SOURCE_UNAVAILABLE",503);return c.json({code:known.code,error:"來源權限尚未確認，請保留草稿並重新檢查。"},known.status as 400|403|404|409|503); }
  const args = { p_workspace: c.get("workspaceId"), p_creator: c.get("userId"), p_request: input.requestId, p_payload: input.payload };
  const namedBrand = input.action === "create_thread" && input.payload.brandId != null;
  if (namedBrand && (typeof input.payload.brandId !== "string" || !uuid.test(input.payload.brandId))) return c.json({ code: "INVALID_INPUT" }, 400);
  const result = namedBrand
    ? await serviceClient().rpc("create_studio_brand_thread", args)
    : await serviceClient().rpc("studio_command", { ...args, p_action: input.action });
  if (result.error) {
    const code = result.error.message;
    if (["WORKFLOW_STALE", "STALE_BRIEF", "IDEMPOTENCY_CONFLICT", "WRONG_STATE"].includes(code)) return c.json({ code, error: "版本已變更，請保留草稿並重新確認" }, 409);
    if (code === "NOT_FOUND") return c.json({ code, error: "找不到這份內容" }, 404);
    if (["SOURCE_PRIVATE", "SOURCE_UNAVAILABLE", "SOURCE_LINEAGE_REQUIRED", "SOURCE_PERMISSION_REQUIRED", "MODEL_CONSENT_REQUIRED"].includes(code)) return c.json({ code, error: "來源未獲分享授權或已撤銷，請重新整理相關段落" }, 403);
    if (["INVALID_INPUT", "INVALID_SELECTION", "INVALID_ACTION", "INVALID_SOURCE", "UNSUPPORTED_COVERAGE", "SOURCE_LIMIT"].includes(code) || ["22P02", "23514", "23502"].includes(result.error.code)) return c.json({ code: "INVALID_INPUT", error: "請檢查內容、項目及來源（每個討論最多 100 項來源）" }, 400);
    return dbError(c, result.error, "studio_unavailable", 503);
  }
  return c.json({ result: result.data });
});
