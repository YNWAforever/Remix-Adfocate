// The before and after inspections must agree on the only candidate and its baseline.
// No command-line input, dotenv, database connection or remote client.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const read = async (file) => (await readFile(new URL(file, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const digest = (text) => createHash("sha256").update(text).digest("hex");

export const version = "20261213001000";
export const historyHash = "42fdefca7a467c5dcf54a263f959610a60a8c814e09171c08685e5eacb1acaae";
const folder = "supabase/proposals/studio-brand-profiles/";
const filename = folder + version + "_studio_brand_profiles.sql";

export async function reviewedProposal() {
  const manifest = await read("../../" + folder + "manifest.json");
  const proposal = JSON.parse(manifest);
  const active = JSON.parse(await read("../../supabase/release-manifest.json"));
  const source = await read("../../" + filename);
  const hash = digest(source);
  if (
    proposal.status !== "proposed" ||
    proposal.path !== filename ||
    proposal.version !== version ||
    hash !== proposal.sha256 ||
    hash !== "4f09df12d14935446d273f1b54d71fc21c3da715dfd1085864ebf5c795512483" ||
    digest(manifest) !== "b009c1665f27664aa98ad918042ad2afc12c1a0c785f4eea0c775528a4b1569f" ||
    active.migrations.some((m) => m.version === version)
  ) {
    throw new Error("The reviewed standalone Studio proposal changed. Stop for review.");
  }
  const prerequisites = (await read("./prerequisites.sql")).trim();
  const catalog = (await read("./catalog.sql")).trim().replace(/;$/, "");
  if (prerequisites.includes(";") || catalog.includes(";")) throw new Error("Expected single inspection queries");
  return { hash, prerequisites, catalog, capabilities: proposal.capabilities };
}

export const beginReview = `begin isolation level repeatable read read only;
set local statement_timeout='15s';
set local lock_timeout='2s';
set local search_path=pg_catalog;`;
