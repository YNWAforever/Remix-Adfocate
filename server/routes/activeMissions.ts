import type { ContentfulStatusCode } from "hono/utils/http-status";
import { Hono } from "hono";
import type { Env } from "../app.js";
import { ActiveMissionError, statusFor } from "../lib/activeMission/errors.js";
import {
  validateFinalizeInput,
  validateSubmitInput,
  validateUploadGrantInput,
} from "../lib/activeMission/creatorActions.js";
import { validateProofEvidenceFinalizeInput, validateProofEvidenceUploadInput, validateSubmitPublicationProofInput } from "../lib/activeMission/publicationProof.js";
import {
  createActiveMissionRepository,
  type ActiveMissionOwner,
  type ActiveMissionRepository,
  type DraftSaveInput,
} from "../lib/activeMission/repo.js";
import { makeUserClient, serviceClient } from "../lib/supabase.js";
import { dbError } from "../lib/httpErrors.js";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function proofMutation(idempotencyKey: string | undefined, body: unknown) {
  const input = body && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown> : {};
  const expectedState = input.expectedState;
  const expectedRevision = input.expectedRevision;
  if (typeof expectedState !== "string" || !expectedState.trim() || typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 0 || typeof idempotencyKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
    throw new ActiveMissionError("VALIDATION_FAILED", "expectedState, expectedRevision, and Idempotency-Key are required");
  }
  return { expectedState: expectedState.trim(), expectedRevision, idempotencyKey: idempotencyKey.trim() };
}

function errorResponse(c: Parameters<Parameters<Hono<Env>["onError"]>[0]>[1], error: unknown) {
  if (error instanceof ActiveMissionError && error.code !== "UNKNOWN") {
    const details = error.details && typeof error.details === "object" && !Array.isArray(error.details)
      ? error.details as Record<string, unknown>
      : {};
    return c.json(
      { error: error.message, code: error.code, ...details },
      statusFor(error.code) as ContentfulStatusCode,
    );
  }
  // Postgres refuses to compare a malformed id, so no such mission or item exists.
  if (Object.values(c.req.param()).some((id) => !UUID.test(id))) {
    return c.json({ error: "Active mission not found", code: "WORKFLOW_NOT_FOUND" }, statusFor("WORKFLOW_NOT_FOUND") as ContentfulStatusCode);
  }
  return dbError(c, { message: error instanceof Error ? error.message : String(error) }, "UNKNOWN", 500);
}

export function createActiveMissionRoutes(injectedRepository?: ActiveMissionRepository) {
  const routes = new Hono<Env>();
  const repository = (c?: { get(name: "jwt"): string }) => injectedRepository ?? createActiveMissionRepository(
    serviceClient(),
    c ? { rewardHandoffClient: makeUserClient(c.get("jwt")) } : undefined,
  );
  const owner = (c: { req: { param(name: string): string }; get(name: "userId" | "workspaceId"): string }): ActiveMissionOwner => ({
    submissionId: c.req.param("submissionId"),
    creatorId: c.get("userId"),
    workspaceId: c.get("workspaceId"),
  });

  routes.get("/:submissionId/workspace", async (c) => {
    try {
      return c.json(await repository(c).getWorkspace(owner(c)));
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.get("/:submissionId/publication/:workItemId", async (c) => {
    try {
      const publication = await repository().getPublication(owner(c), c.req.param("workItemId"));
      return c.json({ publication });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/publication/:workItemId/proofs", async (c) => {
    try {
      const body = await c.req.json<Record<string, unknown>>().catch(() => {
        throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON");
      });
      const mutation = proofMutation(c.req.header("Idempotency-Key"), body);
      const input = validateSubmitPublicationProofInput(body, mutation);
      const result = await repository().submitProof(
        owner(c),
        c.req.param("workItemId"),
        input,
      );
      return c.json(result);
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.patch("/:submissionId/work-items/:workItemId/draft", async (c) => {
    try {
      let input: DraftSaveInput;
      try {
        input = await c.req.json<DraftSaveInput>();
      } catch {
        throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON");
      }
      if (input === null || typeof input !== "object" || Array.isArray(input)) {
        throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be a JSON object");
      }

      const draft = await repository().saveDraft({
        ...owner(c),
        workItemId: c.req.param("workItemId"),
      }, input);
      return c.json({ draft });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/publication/:workItemId/assets/upload-grant", async (c) => {
    try {
      const body = await c.req.json().catch(() => { throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON"); });
      const mutation = proofMutation(c.req.header("Idempotency-Key"), body);
      const repo = repository(c);
      const workspace = await repo.getWorkspace(owner(c));
      const result = await repo.createProofEvidenceUploadGrant({ ...owner(c), workflowId: workspace.workflow.id, workItemId: c.req.param("workItemId") }, validateProofEvidenceUploadInput(body), mutation);
      return c.json(result);
    } catch (error) { return errorResponse(c, error); }
  });

  routes.post("/:submissionId/publication/:workItemId/assets/:assetId/finalize", async (c) => {
    try {
      const body = await c.req.json().catch(() => { throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON"); });
      const mutation = proofMutation(c.req.header("Idempotency-Key"), body);
      const repo = repository(c);
      const workspace = await repo.getWorkspace(owner(c));
      const asset = await repo.finalizeProofEvidence({ ...owner(c), workflowId: workspace.workflow.id, workItemId: c.req.param("workItemId"), assetId: c.req.param("assetId") }, validateProofEvidenceFinalizeInput(body), mutation);
      return c.json({ asset });
    } catch (error) { return errorResponse(c, error); }
  });

  routes.post("/:submissionId/work-items/:workItemId/assets/upload-grant", async (c) => {
    try {
      const body = await c.req.json().catch(() => { throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON"); });
      const result = await repository().createUploadGrant(
        { ...owner(c), workItemId: c.req.param("workItemId") },
        validateUploadGrantInput(body),
      );
      return c.json(result);
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/work-items/:workItemId/assets/:assetId/finalize", async (c) => {
    try {
      const body = await c.req.json().catch(() => { throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON"); });
      const asset = await repository().finalizeAsset(
        { ...owner(c), workItemId: c.req.param("workItemId"), assetId: c.req.param("assetId") },
        validateFinalizeInput(body),
      );
      return c.json({ asset });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/work-items/:workItemId/assets/:assetId/abandon", async (c) => {
    try {
      const body = await c.req.json<{ storageObjectPath?: unknown } | null>().catch(() => null);
      const path = body?.storageObjectPath;
      if (typeof path !== "string" || !path || path.length > 512) {
        throw new ActiveMissionError("VALIDATION_FAILED", "A valid storage object path is required");
      }
      const abandoned = await repository().abandonAsset(
        { ...owner(c), workItemId: c.req.param("workItemId"), assetId: c.req.param("assetId") }, path,
      );
      return c.json({ abandoned });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/work-items/:workItemId/submit", async (c) => {
    try {
      const body = await c.req.json().catch(() => { throw new ActiveMissionError("VALIDATION_FAILED", "Request body must be valid JSON"); });
      const input = validateSubmitInput(body, c.req.header("Idempotency-Key"));
      const result = await repository().submitDraft(
        { ...owner(c), workItemId: c.req.param("workItemId") },
        input,
      );
      return c.json(result);
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  routes.post("/:submissionId/fulfillment/received", async (c) => {
    try {
      const workflow = await repository().receiveFulfillment(owner(c));
      return c.json({ workflow });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  return routes;
}

export const activeMissionRoutes = createActiveMissionRoutes();
