// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../app";
import { ActiveMissionError } from "../lib/activeMission/errors";
import { finalizeAsset, submitDraft } from "../lib/activeMission/creatorActions";
import type { ActiveMissionRepository } from "../lib/activeMission/repo";
import { createActiveMissionRoutes } from "../routes/activeMissions";

const SUBMISSION = "00000000-0000-4000-8000-000000000001";
const ITEM = "00000000-0000-4000-8000-000000000002";
const pgError = (message: string, code = "P0001") => ({ message, code, details: "secret row", hint: "secret hint" });
const failing = (message: string) => ({ rpc: async () => ({ data: null, error: pgError(message) }) }) as unknown as SupabaseClient;

function request(repository: Partial<ActiveMissionRepository>, path: string, init?: RequestInit) {
  const app = new Hono<Env>();
  app.use("*", async (c, next) => { c.set("userId", "creator"); c.set("workspaceId", "workspace"); await next(); });
  app.route("/", createActiveMissionRoutes(repository as ActiveMissionRepository));
  return app.request(path, init);
}
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it.each([
  ["deadline_passed", "DEADLINE_PASSED", 409],
  ["revision_limit_reached", "REVISION_LIMIT_REACHED", 409],
  ["checklist_incomplete", "VALIDATION_FAILED", 400],
  ["submission_content_required", "VALIDATION_FAILED", 400],
  ["duplicate_content", "VALIDATION_FAILED", 400],
  ["validation_failed", "VALIDATION_FAILED", 400],
  ["not_authorized", "NOT_AUTHORIZED", 403],
])("maps the submit rejection %s to %s", async (raised, code, status) => {
  const res = await request(
    { submitDraft: (owner, input) => submitDraft(failing(raised), owner, input) },
    `/${SUBMISSION}/work-items/${ITEM}/submit`,
    { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "key" }, body: JSON.stringify({ expectedRevision: 0 }) },
  );
  expect(res.status).toBe(status);
  expect(await res.json()).toMatchObject({ code });
});

it("maps an upload metadata mismatch to ASSET_UPLOAD_FAILED", async () => {
  await expect(finalizeAsset(failing("upload_metadata_mismatch"),
    { submissionId: SUBMISSION, creatorId: "c", workspaceId: "w", workItemId: ITEM, assetId: ITEM }, { checksum: "x" }))
    .rejects.toMatchObject({ code: "ASSET_UPLOAD_FAILED" });
});

it("hides database details behind a stable code and logs the cause", async () => {
  const error = pgError("relation secret_table does not exist", "42P01");
  const res = await request({ getWorkspace: async () => { throw new ActiveMissionError("UNKNOWN", error.message, error); } }, `/${SUBMISSION}/workspace`);
  expect(res.status).toBe(500);
  const body = await res.json();
  expect(Object.keys(body).sort()).toEqual(["code", "error"]);
  expect(body.code).toBe("UNKNOWN");
  expect(JSON.stringify(body)).not.toContain("secret");
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining("secret_table"));
});

it("answers 404 when an id in the path is malformed", async () => {
  const error = pgError("invalid input syntax for type uuid", "22P02");
  const res = await request({ getWorkspace: async () => { throw new ActiveMissionError("UNKNOWN", error.message, error); } }, "/not-a-uuid/workspace");
  expect(res.status).toBe(404);
  expect(await res.json()).toMatchObject({ code: "WORKFLOW_NOT_FOUND" });
});

it("keeps conflict details the editor needs", async () => {
  const res = await request({ getWorkspace: async () => { throw new ActiveMissionError("WORKFLOW_STALE", "stale", { currentDraft: { revision: 3 } }); } }, `/${SUBMISSION}/workspace`);
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ code: "WORKFLOW_STALE", currentDraft: { revision: 3 } });
});
