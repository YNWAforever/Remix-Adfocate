// @vitest-environment node
// Runs the real supabase-js client against a stubbed fetch, so filters are asserted as PostgREST receives them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.SUPABASE_URL ||= "https://placeholder.supabase.co";
process.env.SUPABASE_ANON_KEY ||= "placeholder-anon-key";
process.env.SUPABASE_SERVICE_KEY ||= "placeholder-service-key";
const { createApp } = await import("../app");
const { app } = createApp();

const USER = "00000000-0000-4000-8000-000000000001";
const WORKSPACE = "00000000-0000-4000-8000-000000000002";
const CAMPAIGN = "00000000-0000-4000-8000-000000000003";
type Call = { method: string; path: string; params: URLSearchParams; body: string };
type Reply = { status?: number; body?: unknown };
let calls: Call[];
let handle: (call: Call) => Reply | undefined;

const dbDown: Reply = { status: 500, body: { code: "XX000", message: "db down", details: null, hint: null } };
const badValue = (code: string): Reply => ({ status: 400, body: { code, message: "invalid input syntax", details: null, hint: null } });

beforeEach(() => {
  calls = [];
  handle = () => undefined;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const call: Call = { method: init?.method ?? "GET", path: url.pathname, params: url.searchParams, body: String(init?.body ?? "") };
    calls.push(call);
    const reply = handle(call)
      ?? (call.path === "/auth/v1/user" ? { body: { id: USER, aud: "authenticated" } }
        : call.path === "/rest/v1/creators" && call.params.has("workspaces.slug")
          ? { body: { id: USER, workspace_id: WORKSPACE, status: "active", workspaces: { slug: "demo" } } }
          : { body: [] });
    return new Response(JSON.stringify(reply.body ?? null), { status: reply.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

const request = (path: string, method = "GET", body?: unknown) => app.request(`/api${path}`, {
  method,
  headers: { Authorization: "Bearer session", "X-Workspace-Slug": "demo", "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const to = (path: string) => calls.filter((call) => call.path === `/rest/v1/${path}`);

describe("workspaceAuth outages", () => {
  it("answers 503, not 403, when the creator lookup fails", async () => {
    handle = (call) => call.path === "/rest/v1/creators" ? dbDown : undefined;
    const res = await request("/notifications/unread-count");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "auth_unavailable" });
  });

  it("answers 503, not 401, when the auth service fails", async () => {
    handle = (call) => call.path === "/auth/v1/user" ? { status: 503, body: { message: "unavailable" } } : undefined;
    expect((await request("/notifications/unread-count")).status).toBe(503);
  });

  it("answers 503 when the auth service rate-limits the check", async () => {
    handle = (call) => call.path === "/auth/v1/user" ? { status: 429, body: { code: "over_request_rate_limit", message: "slow down" } } : undefined;
    expect((await request("/notifications/unread-count")).status).toBe(503);
  });

  it.each(["/auth/v1/user", "/rest/v1/workspaces"])("answers 503 from bootstrap when %s fails", async (path) => {
    handle = (call) => call.path === path ? { status: 500, body: { code: "XX000", message: "down" } } : undefined;
    expect((await request("/me/bootstrap", "POST", { slug: "demo" })).status).toBe(503);
  });

  it("still rejects bad tokens and creators outside the workspace", async () => {
    handle = (call) => call.path === "/auth/v1/user" ? { status: 403, body: { code: "bad_jwt", message: "invalid JWT" } } : undefined;
    expect((await request("/notifications/unread-count")).status).toBe(401);
    handle = (call) => call.path === "/rest/v1/creators"
      ? { status: 406, body: { code: "PGRST116", message: "no rows", details: null, hint: null } } : undefined;
    expect((await request("/notifications/unread-count")).status).toBe(403);
  });
});

describe("closed mission detail", () => {
  it.each([true, false])("only returns a closed mission when the caller has a submission (%s)", async (hasSubmission) => {
    handle = (call) => {
      if (call.path === "/rest/v1/missions") {
        return { body: call.params.get("status") === "eq.active" ? [] : [{ id: CAMPAIGN, status: "closed", slug: "summer" }] };
      }
      if (call.path === "/rest/v1/mission_submissions") {
        return { body: hasSubmission ? [{ id: CAMPAIGN }] : [] };
      }
    };
    const response = await request("/missions/summer");
    expect(response.status).toBe(hasSubmission ? 200 : 404);
    expect(to("mission_submissions")[0]?.params.get("creator_id")).toBe(`eq.${USER}`);
    expect(to("mission_submissions")[0]?.params.get("workspace_id")).toBe(`eq.${WORKSPACE}`);
    expect(to("mission_submissions")[0]?.params.get("mission_id")).toBe(`eq.${CAMPAIGN}`);
  });
});

describe("campaign reads", () => {
  const campaign = (call: Call): Reply | undefined => call.path === "/rest/v1/campaigns"
    ? { body: [{ id: CAMPAIGN, status: "active", slug: "summer" }] } : undefined;

  it.each(["campaign_missions", "campaign_participants", "rpc/rank_campaign"])(
    "fails the detail instead of reporting empty progress when %s fails", async (table) => {
      handle = (call) => call.path === `/rest/v1/${table}` ? dbDown : campaign(call);
      expect((await request("/campaigns/summer")).status).toBe(500);
    });

  it.each(["campaigns", "rpc/rank_campaign", "creators", "campaign_rank_snapshots"])(
    "fails the leaderboard when %s fails", async (table) => {
      handle = (call) => {
        if (call.path === `/rest/v1/${table}` && !call.params.has("workspaces.slug")) return dbDown;
        if (call.path === "/rest/v1/rpc/rank_campaign") return { body: [{ creator_id: USER, rank: 1, approved: 1, avg_quality: 5 }] };
        return campaign(call);
      };
      expect((await request("/campaigns/summer/leaderboard")).status).toBe(500);
    });

  it("reads only the caller's standing for the detail", async () => {
    handle = (call) => call.path === "/rest/v1/rpc/rank_campaign"
      ? { body: [{ creator_id: USER, rank: 1500, approved: 2, avg_quality: 4 }] } : campaign(call);
    const res = await request("/campaigns/summer");
    expect((await res.json()).my_progress.rank).toBe(1500);
    expect(to("rpc/rank_campaign")[0]!.params.get("creator_id")).toBe(`eq.${USER}`);
  });

  it("pages the ranking and batches profile ids so every row keeps its name", async () => {
    const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
    const all = Array.from({ length: 1050 }, (_, i) => ({ creator_id: id(i), rank: i + 1, approved: 1, avg_quality: 5 }));
    handle = (call) => {
      if (call.path === "/rest/v1/rpc/rank_campaign") {
        const from = Number(call.params.get("offset") ?? 0);
        return { body: all.slice(from, from + Math.min(1000, Number(call.params.get("limit") ?? 1000))) };
      }
      if (call.path === "/rest/v1/creators" && call.params.has("id")) {
        const ids = call.params.get("id")!.slice(4, -1).split(",");
        return { body: ids.map((value) => ({ id: value, display_name: `N${value.slice(-4)}`, avatar_url: null, level: 1 })) };
      }
      return campaign(call);
    };
    const { leaderboard } = await (await request("/campaigns/summer/leaderboard")).json();
    expect(leaderboard).toHaveLength(1050);
    expect(leaderboard.at(-1)).toMatchObject({ rank: 1050, display_name: "N1049" });
    for (const call of to("creators").filter((entry) => entry.params.has("id"))) {
      expect(call.params.get("id")!.split(",").length).toBeLessThanOrEqual(100);
    }
  });
});

describe("content reads", () => {
  const row = (slug: string, tags: string[] = ["skincare"]) => ({
    id: slug, slug, kind: "article", title_zh: slug, title_en: null, excerpt_zh: null, excerpt_en: null, body_zh: "x", body_en: null,
    cover_image_url: null, published_at: null, pinned: false, pinned_rank: null, views: 0,
    content_categories: { slug: "creator-tips", label_zh: "創作心得", label_en: null },
    content_item_tags: tags.map((tag) => ({ content_tags: { slug: tag, label_zh: tag, label_en: null } })),
  });
  const isDetail = (call: Call) => call.path === "/rest/v1/content_items" && call.params.get("slug") === "eq.main";

  it("inner-joins the category only when filtering by it", async () => {
    await request("/content?category=creator-tips");
    await request("/content");
    const [filtered, plain] = to("content_items");
    expect(filtered!.params.get("select")).toContain("content_categories!inner(");
    expect(filtered!.params.get("content_categories.slug")).toBe("eq.creator-tips");
    expect(plain!.params.get("select")).not.toContain("!inner");
  });

  it("finds related articles by any shared tag while returning all of their tags", async () => {
    handle = (call) => isDetail(call) ? { body: [row("main", ["skincare", "tips"])] }
      : call.path === "/rest/v1/content_items" ? { body: [row("other", ["skincare", "makeup"])] } : undefined;
    const { related } = await (await request("/content/main")).json();
    expect(related).toMatchObject([{ slug: "other", tags: ["skincare", "makeup"] }]);
    const query = to("content_items")[1]!.params;
    expect(query.get("select")).toContain("tag_match:content_item_tags!inner(content_tags!inner(slug))");
    expect(query.get("tag_match.content_tags.slug")).toBe("in.(skincare,tips)");
  });

  it("falls back to the same category through an inner join, and logs a failed lookup", async () => {
    handle = (call) => isDetail(call) ? { body: [row("main")] }
      : call.path !== "/rest/v1/content_items" ? undefined
        : call.params.has("tag_match.content_tags.slug") ? dbDown : { body: [row("sibling")] };
    const res = await request("/content/main");
    expect(res.status).toBe(200);
    expect((await res.json()).related).toMatchObject([{ slug: "sibling" }]);
    expect(to("content_items").at(-1)!.params.get("select")).toContain("content_categories!inner(");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("related_content_failed"));
  });
});

describe("malformed input answers 400", () => {
  it("rejects a bad notification cursor and bad notification ids", async () => {
    handle = (call) => call.path === "/rest/v1/notifications" && call.params.has("created_at") ? badValue("22007")
      : call.path === "/rest/v1/notifications" && call.method === "PATCH" ? badValue("22P02") : undefined;
    expect((await request("/notifications?before=garbage")).status).toBe(400);
    expect((await request("/notifications/read", "POST", { ids: ["nope"] })).status).toBe(400);
  });

  it("treats a null notification body as no ids", async () => {
    const res = await request("/notifications/read", "POST", null);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 0 });
  });

  it("rejects a gift id that is not a UUID", async () => {
    handle = (call) => call.path === "/rest/v1/rpc/redeem_gift" ? badValue("22P02") : undefined;
    const res = await request("/redemption/redeem", "POST", { gift_id: "nope" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "bad_request" });
  });

  it("rejects a null avatar account body", async () => {
    expect((await request("/me/avatar/from-social", "POST", null)).status).toBe(400);
  });

  it("rejects null for the non-nullable profile lists", async () => {
    expect((await request("/me/profile", "PUT", { social_handles: null })).status).toBe(400);
    expect((await request("/onboarding/profile", "PUT", { categories: null })).status).toBe(400);
  });
});

describe("account identity lookups", () => {
  const lookupFails = (call: Call): Reply | undefined => call.path.startsWith("/auth/v1/admin/users/") && call.method === "GET"
    ? { status: 500, body: { message: "auth down" } } : undefined;

  it("does not report a deletion complete when the identity could not be read", async () => {
    handle = lookupFails;
    const res = await request("/me/delete", "POST", { confirm: "DELETE" });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "deletion_incomplete" });
    expect(calls.some((call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "PUT")).toBe(false);
  });

  it("does not export a silently blank identity", async () => {
    handle = lookupFails;
    expect((await request("/me/export")).status).toBe(503);
  });
});

describe("mission matcher day boundary", () => {
  it("stops suggesting a mission once its Hong Kong deadline day has ended", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T17:00:00.000Z") }); // 01:00 HKT on the 24th
    const mission = (slug: string, deadline: string) => ({
      id: slug, slug, title: slug, category: null, mission_type: "ugc", required_level: "L0", points_reward: 1, cash_reward: null,
      deadline, quota: 5, filled: 0, access_type: "open", status: "active",
    });
    handle = (call) => call.path === "/rest/v1/missions" ? { body: [mission("ended", "2026-12-23"), mission("last-day", "2026-12-24")] }
      : call.path === "/rest/v1/creators" && !call.params.has("workspaces.slug") ? { body: { level: "L0", categories: [] } } : undefined;
    const { matches } = await (await request("/match?lang=en")).json();
    expect(matches.map((entry: { slug: string }) => entry.slug)).toEqual(["last-day"]);
  });
});
