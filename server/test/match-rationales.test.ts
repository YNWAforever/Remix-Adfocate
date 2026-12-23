import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../app";

const h = vi.hoisted(() => ({ enhance: vi.fn(), rows: {} as Record<string, unknown> }));
vi.mock("../lib/llm.js", () => ({ enhanceRationales: h.enhance }));
vi.mock("../lib/supabase.js", () => ({
  makeUserClient: () => ({
    from: (table: string) => {
      const result = Promise.resolve({ data: h.rows[table], error: null });
      const query = Object.assign(result, {
        select: () => query, eq: () => query, limit: () => query, single: () => query,
      });
      return query;
    },
  }),
}));

import { matchRoutes } from "../routes/match";

const app = new Hono<Env>();
app.use("*", async (c, next) => {
  c.set("userId", "u1"); c.set("workspaceId", "w1"); c.set("jwt", "test");
  await next();
});
app.route("/match", matchRoutes);

const mission = (n: number) => ({
  id: `m${n}`, slug: `s${n}`, title: `Mission ${n}`, category: "美妝", mission_type: "ugc", access_type: "open",
  required_level: "L0", points_reward: 100, cash_reward: null, deadline: null, quota: 10, filled: 0, status: "active",
});

beforeEach(() => {
  h.enhance.mockReset();
  h.rows = {
    creators: { level: "L0", categories: ["美妝"] },
    mission_submissions: [], creator_social_accounts: [],
    missions: Array.from({ length: 10 }, (_, i) => mission(i)),
  };
});

describe("GET /match", () => {
  it("returns the ranked list without asking the AI", async () => {
    const res = await app.request("/match?lang=zh");
    expect(res.status).toBe(200);
    const { matches } = await res.json() as { matches: { rationale: string }[] };
    expect(matches).toHaveLength(10);
    expect(matches.every((m) => m.rationale.length > 0)).toBe(true);
    expect(h.enhance).not.toHaveBeenCalled();
  });
});

describe("GET /match/rationales", () => {
  it("rewords the top eight of the same ranking, with the reason each rewrite was made from", async () => {
    h.enhance.mockResolvedValue({ m0: "改寫後", unknown: "無關" });
    const { matches } = await (await app.request("/match?lang=zh")).json() as { matches: { id: string; rationale: string }[] };
    const res = await app.request("/match/rationales");
    expect(res.status).toBe(200);
    const source = matches.find((m) => m.id === "m0")!.rationale;
    expect(await res.json()).toEqual({ rationales: { m0: { source, text: "改寫後" } } });
    const sent = h.enhance.mock.calls[0][0] as { id: string; rationale: string }[];
    expect(sent.map(({ id, rationale }) => ({ id, rationale })))
      .toEqual(matches.slice(0, 8).map(({ id, rationale }) => ({ id, rationale })));
  });

  it("returns no rewording when the AI gives none", async () => {
    h.enhance.mockResolvedValue(null);
    expect(await (await app.request("/match/rationales")).json()).toEqual({ rationales: {} });
  });
});
