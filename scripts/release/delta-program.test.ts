// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileDeltaProgram, bindDeltaExecutionContext, type DeltaProgramBindings } from "./delta-program";

const root = fileURLToPath(new URL("../../", import.meta.url));
const h = (text: string) => createHash("sha256").update(text).digest("hex");
async function bindings(): Promise<DeltaProgramBindings> {
  const hashFile = async (path: string) => h((await readFile(resolve(root, path), "utf8")).replace(/\r\n?/g, "\n"));
  return { sourceCommit: "dc2416adb34dea2a42f84d2e2760bd0e6a4be905", targetBindingHash: h("synthetic-test-target-no-source-connection"),
    collectorSha256: await hashFile("scripts/release/delta-semantic-capture.sql"), canonicalizerSha256: await hashFile("scripts/release/delta-fingerprint.ts"),
    invariantCollectorSha256: await hashFile("scripts/release/delta-invariant-capture.sql"),
    deferredAbsenceHashes: { "20261103215321": h("synthetic-absence-receipt-growth"), "20261104134202": h("synthetic-absence-receipt-publish") },
    retiredConstraintAbsenceHash: h("synthetic-retired-constraint-absence") };
}

describe("real repository combined-baseline program derivation (offline only)", () => {
  it("does not compile the historical XP program for the expanded migration catalogue", async () => {
    await expect(compileDeltaProgram(root, await bindings())).rejects.toThrow(/closed 67-source scope/);
  });
  it("binds fixed hashes and expiry through safe transaction-local context only", () => {
    const context = bindDeltaExecutionContext({ evidenceDigest: h("evidence"), programSha256: h("program"), scopeDigest: h("scope"), expiresAt: "2026-11-14T00:00:00.000Z" });
    expect(context).toContain("set_config('adfocate.release_bindings'");
    expect(context).toContain("true");
    expect(context).not.toMatch(/COMMIT|ROLLBACK/);
    expect(() => bindDeltaExecutionContext({ evidenceDigest: "';DROP SCHEMA public CASCADE;--", programSha256: h("p"), scopeDigest: h("s"), expiresAt: "invalid" })).toThrow();
  });
});
