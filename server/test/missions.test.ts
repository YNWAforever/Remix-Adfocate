import { FIXTURE_WORKSPACE_SLUG, FIXTURE_WORKSPACE_NAME } from "./helpers";
import { fixtureName } from "./helpers";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createApp } from "../app";
import {
  joinMissionWithWorkflowRecovery,
  submitMissionForMode,
  MY_MISSIONS_SELECT,
} from "../routes/missions";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  makeCreator,
  makeMission,
  cleanup,
  hasSupabaseEnv,
  seedActiveMission,
  serviceForTests,
  creatorRewardSnapshot,
} from "./helpers";

const { app } = createApp();
const suite = hasSupabaseEnv ? describe : describe.skip;

function activeWorkspaceDbCasesEnabled(env: NodeJS.ProcessEnv) {
  return env.LEGACY_ONLY !== "1";
}

const activeWorkspaceDbIt = activeWorkspaceDbCasesEnabled(process.env) ? it : it.skip;

describe("legacy rehearsal test selection", () => {
  it("skips active-workspace database cases only for the pre-expansion legacy gate", () => {
    expect(activeWorkspaceDbCasesEnabled({ LEGACY_ONLY: "1" })).toBe(false);
    expect(activeWorkspaceDbCasesEnabled({})).toBe(true);
  });
});

function req(path: string, jwt: string, init: RequestInit = {}) {
  return app.request(`/api${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${jwt}`,
      "X-Workspace-Slug": FIXTURE_WORKSPACE_SLUG,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

describe("mission route behavior without a live database", () => {
  it("falls back to legacy mission lookup when production lacks workflow mode", async () => {
    const routes = await import("../routes/missions") as Record<string, unknown>;
    const lookup = routes.findMissionForMode;
    expect(lookup).toBeTypeOf("function");
    if (typeof lookup !== "function") return;

    const selects: string[] = [];
    const maybeSingleResults = [
      {
        data: null,
        error: {
          code: "42703",
          message: "column missions.creator_workflow_mode does not exist",
        },
      },
      { data: { id: "mission-legacy" }, error: null },
    ];
    const maybeSingle = vi.fn(async () => maybeSingleResults.shift());
    const eq = vi.fn(() => ({ eq, maybeSingle }));
    const select = vi.fn((columns: string) => {
      selects.push(columns);
      return { eq };
    });
    const from = vi.fn(() => ({ select }));

    const result = await lookup(
      { from } as unknown as SupabaseClient,
      "workspace-1",
      "mission-slug",
      true,
    );

    expect(selects).toEqual(["id, creator_workflow_mode", "id"]);
    expect(result).toEqual({
      data: { id: "mission-legacy", creator_workflow_mode: "legacy" },
      error: null,
    });
    expect(eq).toHaveBeenCalledWith("status", "active");
  });

  it("does not hide unrelated mission lookup failures behind legacy mode", async () => {
    const routes = await import("../routes/missions") as Record<string, unknown>;
    const lookup = routes.findMissionForMode;
    expect(lookup).toBeTypeOf("function");
    if (typeof lookup !== "function") return;

    const failure = { code: "42501", message: "permission denied for table missions" };
    const maybeSingle = vi.fn(async () => ({ data: null, error: failure }));
    const eq = vi.fn(() => ({ eq, maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));

    const result = await lookup(
      { from } as unknown as SupabaseClient,
      "workspace-1",
      "mission-slug",
      true,
    );

    expect(result).toEqual({ data: null, error: failure });
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("falls back to the legacy my-missions projection on the same schema skew", async () => {
    const routes = await import("../routes/missions") as Record<string, unknown>;
    const list = routes.listMyMissions;
    expect(list).toBeTypeOf("function");
    if (typeof list !== "function") return;

    const selects: string[] = [];
    const queryResults = [
      {
        data: null,
        error: {
          code: "42703",
          message: "column missions.creator_workflow_mode does not exist",
        },
      },
      {
        data: [{ id: "submission-1", missions: { slug: "legacy-mission" } }],
        error: null,
      },
    ];
    const order = vi.fn(async () => queryResults.shift());
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn((columns: string) => {
      selects.push(columns);
      return { eq };
    });
    const from = vi.fn(() => ({ select }));

    const result = await list(
      { from } as unknown as SupabaseClient,
      "creator-1",
      undefined,
    );

    expect(selects).toEqual([
      expect.stringContaining("creator_workflow_mode"),
      expect.not.stringContaining("creator_workflow_mode"),
    ]);
    expect(result).toEqual({
      data: [{ id: "submission-1", missions: { slug: "legacy-mission" } }],
      error: null,
      resubmitAvailable: true,
    });
  });
  it("keeps my-missions readable before the resubmission migration is applied", async () => {
    const routes = await import("../routes/missions") as Record<string, unknown>;
    const list = routes.listMyMissions;
    expect(list).toBeTypeOf("function");
    if (typeof list !== "function") return;

    const selects: string[] = [];
    const queryResults = [
      { data: null, error: { code: "42703", message: "column mission_submissions.resubmit_count does not exist" } },
      { data: [{ id: "submission-1", missions: { slug: "mission-1" } }], error: null },
    ];
    const order = vi.fn(async () => queryResults.shift());
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn((columns: string) => {
      selects.push(columns);
      return { eq };
    });
    const from = vi.fn(() => ({ select }));

    const result = await list({ from } as unknown as SupabaseClient, "creator-1", undefined);

    expect(selects).toHaveLength(2);
    expect(selects[0]).toContain("resubmit_count");
    expect(selects[1]).not.toContain("resubmit_count");
    expect(result).toMatchObject({ error: null, resubmitAvailable: false });
  });

  it("selects workflow mode and active workflow id for creator mission entry points", () => {
    expect(MY_MISSIONS_SELECT).toContain("creator_workflow_mode");
    expect(MY_MISSIONS_SELECT).toContain("mission_workflows(id)");
    expect(MY_MISSIONS_SELECT).toContain("missions!inner");
  });



  it("retries an active-workspace join atomically after workflow creation failed", async () => {
    const mission = { id: "mission-1", creator_workflow_mode: "active_workspace" };
    const submission = {
      id: "submission-1",
      mission_id: mission.id,
      creator_id: "creator-1",
      workspace_id: "workspace-1",
      status: "joined",
    };
    let xp = 0;
    let filled = 0;
    let joinAttempts = 0;
    const rpc = vi.fn(async (name: string, args: Record<string, string>) => {
      expect(name).toBe("join_active_mission");
      expect(args).toEqual({ p_mission: mission.id });
      joinAttempts += 1;
      if (joinAttempts === 1) {
        return { data: null, error: { message: "workflow_failed" } };
      }
      xp += 10;
      filled += 1;
      return {
        data: {
          submission,
          workflow: { id: "workflow-1", mission_submission_id: submission.id },
          rewardContract: { id: "contract-1", xp_amount: 0 },
        },
        error: null,
      };
    });
    const from = vi.fn();
    const client = { rpc, from } as unknown as SupabaseClient;

    const first = await joinMissionWithWorkflowRecovery(
      client,
      mission,
      "creator-1",
      "workspace-1",
    );
    expect(first.error?.message).toBe("workflow_failed");

    const second = await joinMissionWithWorkflowRecovery(
      client,
      mission,
      "creator-1",
      "workspace-1",
    );
    expect(second).toEqual({
      data: {
        submission,
        workflow: { id: "workflow-1", mission_submission_id: submission.id },
        rewardContract: { id: "contract-1", xp_amount: 0 },
      },
      error: null,
    });
    expect(rpc.mock.calls).toEqual([
      ["join_active_mission", { p_mission: "mission-1" }],
      ["join_active_mission", { p_mission: "mission-1" }],
    ]);
    expect(from).not.toHaveBeenCalled();
    expect({ xp, filled }).toEqual({ xp: 10, filled: 1 });
  });

  it("keeps legacy already_joined behavior unchanged", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "already_joined" } }));
    const from = vi.fn();
    const result = await joinMissionWithWorkflowRecovery(
      { rpc, from } as unknown as SupabaseClient,
      { id: "mission-legacy", creator_workflow_mode: "legacy" },
      "creator-1",
      "workspace-1",
    );

    expect(result.error?.message).toBe("already_joined");
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("does not recover an active-workspace submission in the wrong state", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "already_joined" } }));
    const maybeSingle = vi.fn(async () => ({
      data: { id: "submission-1", status: "submitted" },
      error: null,
    }));
    const eq = vi.fn(() => ({ eq, maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    const result = await joinMissionWithWorkflowRecovery(
      { rpc, from } as unknown as SupabaseClient,
      { id: "mission-1", creator_workflow_mode: "active_workspace" },
      "creator-1",
      "workspace-1",
    );

    expect(result.error?.message).toBe("already_joined");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("guards active-workspace submit without calling submit_mission", async () => {
    const rpc = vi.fn();
    const result = await submitMissionForMode(
      { rpc } as unknown as SupabaseClient,
      { id: "mission-1", creator_workflow_mode: "active_workspace" },
      { content_urls: ["https://example.com/post"] },
    );

    expect(result).toEqual({ mismatch: true, data: null, error: null });
    expect(rpc).not.toHaveBeenCalled();
  });
});

suite("mission join", () => {
  let koc: { userId: string; jwt: string };
  beforeAll(async () => {
    await cleanup();
    koc = await makeCreator(fixtureName("join@test.local"), 0);
  });
  afterAll(cleanup);

  it("joins an open mission: row created, status joined, +10 XP", async () => {
    await makeMission({ slug: fixtureName("test-join-ok"), points_reward: 100, quota: 5 });
    const res = await req(fixtureName("/missions/test-join-ok/join"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("joined");
    expect(body.xp_awarded).toBe(10);

    const me = await req("/me", koc.jwt);
    expect((await me.json()).xp).toBe(10);
  });

  it("rejects a second join with already_joined", async () => {
    const res = await req(fixtureName("/missions/test-join-ok/join"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("already_joined");
  });

  it("rejects join when the mission is full", async () => {
    await makeMission({ slug: fixtureName("test-join-full"), quota: 1, filled: 1 });
    const res = await req(fixtureName("/missions/test-join-full/join"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("mission_full");
  });

  it("rejects join on a non-open (application) mission", async () => {
    await makeMission({ slug: fixtureName("test-join-gated"), access_type: "application" });
    const res = await req(fixtureName("/missions/test-join-gated/join"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("not_open");
  });

  it("rejects join on a closed mission with 404 (status guard fires before RPC)", async () => {
    await makeMission({ slug: fixtureName("test-join-closed"), status: "closed" });
    const res = await req(fixtureName("/missions/test-join-closed/join"), koc.jwt, { method: "POST" });
    // B1 guard: join lookup filters .eq("status","active"), so closed missions are
    // not_found at the DB level — consistent with GET /:slug and missionAuthoring tests.
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("not_found");
  });

  it("404s an unknown mission slug", async () => {
    const res = await req(fixtureName("/missions/test-does-not-exist/join"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(404);
  });

  activeWorkspaceDbIt("creates one workflow for an active-workspace direct join", async () => {
    const active = await seedActiveMission({
      email: fixtureName("active-route-join@test.local"),
      slug: fixtureName("test-active-route-join"),
      deliverables: [{ title: "Instagram post", platform: "instagram" }],
    });
    const svc = serviceForTests();
    const removed = await svc.from("mission_submissions").delete().eq("id", active.submission.id);
    expect(removed.error).toBeNull();
    const before = await creatorRewardSnapshot(active.creator.id);

    const first = await req(fixtureName("/missions/test-active-route-join/join"), active.creator.jwt, { method: "POST" });
    expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.submission.status).toBe("joined");
    expect(body.workflow).toMatchObject({
      mission_submission_id: body.submission.id,
      state: "drafting",
    });
    const afterFirst = await creatorRewardSnapshot(active.creator.id);
    const missionAfterFirst = await svc.from("missions").select("filled").eq("id", active.mission.id).single();
    expect(missionAfterFirst.error).toBeNull();

    const repeated = await req(fixtureName("/missions/test-active-route-join/join"), active.creator.jwt, { method: "POST" });
    expect(repeated.status).toBe(200);
    const repeatedBody = await repeated.json();
    expect(repeatedBody.submission.id).toBe(body.submission.id);
    expect(repeatedBody.workflow.id).toBe(body.workflow.id);
    const workflows = await svc.from("mission_workflows").select("id").eq("mission_submission_id", body.submission.id);
    expect(workflows.error).toBeNull();
    expect(workflows.data).toHaveLength(1);
    const afterRepeated = await creatorRewardSnapshot(active.creator.id);
    expect(afterFirst).toEqual(before);
    expect(body.submission.xp_awarded).toBe(0);
    expect(afterRepeated).toEqual(afterFirst);
    const missionAfterRepeated = await svc.from("missions").select("filled").eq("id", active.mission.id).single();
    expect(missionAfterRepeated.error).toBeNull();
    expect(missionAfterFirst.data?.filled).toBe(1);
    expect(missionAfterRepeated.data?.filled).toBe(missionAfterFirst.data?.filled);
  });
});

suite("mission submit", () => {
  let koc: { userId: string; jwt: string };
  beforeAll(async () => {
    await cleanup();
    koc = await makeCreator(fixtureName("submit@test.local"), 0);
    await makeMission({ slug: fixtureName("test-submit-ok"), points_reward: 100, quota: 5 });
    await req(fixtureName("/missions/test-submit-ok/join"), koc.jwt, { method: "POST" });
  });
  afterAll(cleanup);

  it("submits content: status submitted, +25 XP (total 35)", async () => {
    const res = await req(fixtureName("/missions/test-submit-ok/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: ["https://ig.com/p/abc"] }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("submitted");
    expect(body.content_urls).toEqual(["https://ig.com/p/abc"]);
    expect(body.submitted_at).toBeTruthy();
    expect(body.xp_awarded).toBe(35);
  });

  it("rejects an empty content_urls array", async () => {
    await makeMission({ slug: fixtureName("test-submit-empty"), quota: 5 });
    await req(fixtureName("/missions/test-submit-empty/join"), koc.jwt, { method: "POST" });
    const res = await req(fixtureName("/missions/test-submit-empty/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: [] }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_evidence");
  });

  it("bounds legacy evidence counts and URL length", async () => {
    const tooMany = await req(fixtureName("/missions/test-submit-ok/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: Array.from({ length: 21 }, (_, i) => `https://example.test/${i}`) }),
    });
    expect(tooMany.status).toBe(400);
    expect((await tooMany.json()).code).toBe("invalid_evidence");

    const tooLong = await req(fixtureName("/missions/test-submit-ok/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: [`https://example.test/${"x".repeat(2048)}`] }),
    });
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).code).toBe("invalid_evidence");
  });

  it("rejects oversized submission_data before calling the RPC", async () => {
    const res = await req(fixtureName("/missions/test-submit-ok/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: ["https://example.test/work"], submission_data: { note: "x".repeat(4001) } }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_request");
  });

  it("rejects submit before join (wrong_state)", async () => {
    await makeMission({ slug: fixtureName("test-submit-nojoin"), quota: 5 });
    const res = await req(fixtureName("/missions/test-submit-nojoin/submit"), koc.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: ["https://x"] }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("wrong_state");
  });

  activeWorkspaceDbIt("rejects legacy submit for active-workspace missions without mutating rewards", async () => {
    const active = await seedActiveMission({
      email: fixtureName("active-route-submit@test.local"),
      slug: fixtureName("test-active-route-submit"),
      deliverables: [{ title: "Instagram reel", platform: "instagram" }],
    });
    const before = await creatorRewardSnapshot(active.creator.id);

    const response = await req(fixtureName("/missions/test-active-route-submit/submit"), active.creator.jwt, {
      method: "PUT",
      body: JSON.stringify({ content_urls: ["https://example.com/post"] }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "WORKFLOW_MODE_MISMATCH" });
    expect(await creatorRewardSnapshot(active.creator.id)).toEqual(before);
    const stored = await serviceForTests()
      .from("mission_submissions")
      .select("status, xp_awarded, points_awarded")
      .eq("id", active.submission.id)
      .single();
    expect(stored.error).toBeNull();
    expect(stored.data).toMatchObject({ status: "joined", xp_awarded: 0, points_awarded: 0 });
  });
});

suite("mission list + my + apply", () => {
  let koc: { userId: string; jwt: string };
  beforeAll(async () => {
    await cleanup();
    koc = await makeCreator(fixtureName("list@test.local"), 0);
    await makeMission({ slug: fixtureName("test-list-joined"), quota: 5 });
    await req(fixtureName("/missions/test-list-joined/join"), koc.jwt, { method: "POST" });
  });
  afterAll(cleanup);

  it("GET / annotates joined missions with my_status", async () => {
    const res = await req("/missions", koc.jwt);
    expect(res.status).toBe(200);
    const { missions } = await res.json();
    const joined = missions.find((m: { slug: string }) => m.slug === fixtureName("test-list-joined"));
    expect(joined.my_status).toBe("joined");
    // a seed mission the koc never joined stays null
    const other = missions.find((m: { slug: string }) => m.slug === fixtureName("ugc-cafe"));
    expect(other.my_status).toBeNull();
  });

  it("GET /my returns the caller's submissions", async () => {
    const res = await req("/missions/my", koc.jwt);
    expect(res.status).toBe(200);
    const { submissions } = await res.json();
    expect(submissions).toHaveLength(1);
    expect(submissions[0].status).toBe("joined");
    expect(submissions[0].missions.slug).toBe(fixtureName("test-list-joined"));
  });

  it("GET /my?status=approved filters to none here", async () => {
    const res = await req("/missions/my?status=approved", koc.jwt);
    expect((await res.json()).submissions).toHaveLength(0);
  });

  it("POST /:slug/apply applies to an application mission (→ applied)", async () => {
    await makeMission({ slug: fixtureName("test-apply-gated"), access_type: "application" });
    const res = await req(fixtureName("/missions/test-apply-gated/apply"), koc.jwt, { method: "POST" });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("applied");
  });

  it("GET /:slug returns the brief fields + brand", async () => {
    await makeMission({ slug: fixtureName("test-brief-fields"), access_type: "open" });
    const res = await req(fixtureName("/missions/test-brief-fields"), koc.jwt);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.brand).toBe(FIXTURE_WORKSPACE_NAME); // exact name joined from the selected fixture workspace
    expect(Array.isArray(body.deliverables)).toBe(true);
    expect(Array.isArray(body.requirements)).toBe(true);
    expect(Array.isArray(body.platforms)).toBe(true);
    expect(body).not.toHaveProperty("workspaces");   // nested join flattened away
  });

  it("does not leak another creator's submissions via /my (RLS isolation)", async () => {
    // koc joined test-list-joined above; a different creator must see none of it.
    const other = await makeCreator(fixtureName("list-other@test.local"), 0);
    const res = await req("/missions/my", other.jwt);
    expect(res.status).toBe(200);
    expect((await res.json()).submissions).toHaveLength(0);
  });
});
