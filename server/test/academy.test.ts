import { FIXTURE_WORKSPACE_SLUG } from "./helpers";
import { fixtureName } from "./helpers";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createApp } from "../app";
import { makeCreator, cleanup, hasSupabaseEnv } from "./helpers";

const { app } = createApp();
const suite = hasSupabaseEnv ? describe : describe.skip;

function koreq(path: string, jwt: string) {
  return app.request(`/api${path}`, { headers: { Authorization: `Bearer ${jwt}`, "X-Workspace-Slug": FIXTURE_WORKSPACE_SLUG } });
}

suite("GET /api/academy (creator reads)", () => {
  let jwt: string;
  beforeAll(async () => {
    await cleanup();
    ({ jwt } = await makeCreator(fixtureName("academy-reader@test.local")));
  });
  afterAll(async () => {
    await cleanup();
  });

  it("returns the four published groups", async () => {
    const res = await koreq("/academy?lang=zh-HK", jwt);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.docs.length).toBe(8);
    expect(body.tracks.length).toBe(9);
    expect(body.playbooks.length).toBe(6);
    expect(body.resources.length).toBe(8);
    // list bundle omits body
    expect(body.docs[0].body).toBeUndefined();
    // track metadata is localized to a scalar
    expect(typeof body.tracks[0].meta.duration).toBe("string");
    expect(body.tracks[0].meta.levelLabel).toBeTruthy();
  });

  it("returns a guide_doc body via /doc/:slug", async () => {
    const res = await koreq("/academy/doc/leveling?lang=zh-HK", jwt);
    expect(res.status).toBe(200);
    const { item } = await res.json();
    expect(item.title).toBe("等級制度");
    expect(item.body).toContain("經驗值");
    expect(item.body.startsWith("---")).toBe(false); // frontmatter stripped
  });

  it("returns a track via /track/:slug with excerpt", async () => {
    const res = await koreq("/academy/track/a1?lang=en", jwt);
    expect(res.status).toBe(200);
    const { item } = await res.json();
    expect(item.title).toBe("KOC Starter Bootcamp");
    expect(item.excerpt).toBeTruthy();
    expect(item.requiredLevel).toBe("L0");
  });

  it("marks playbooks and templates without a body as preparing", async () => {
    const body = await (await koreq("/academy?lang=en", jwt)).json();
    for (const item of [...body.playbooks, ...body.resources]) expect(item.contentStatus).toMatch(/^(available|preparing)$/);
    expect(body.docs[0].contentStatus).toBeUndefined();
  });

  it("opens a playbook via /doc/:slug but never a track", async () => {
    expect((await koreq("/academy/doc/pb-beauty?lang=en", jwt)).status).toBe(200);
    expect((await koreq("/academy/doc/a1?lang=en", jwt)).status).toBe(404);
  });

  it("404s an unknown slug", async () => {
    const res = await koreq("/academy/doc/nope", jwt);
    expect(res.status).toBe(404);
  });
});
