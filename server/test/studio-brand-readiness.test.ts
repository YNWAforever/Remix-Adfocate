// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { fixture, studio } from "./helpers/integrations-fixture.js";

const dir = "supabase/proposals/studio-brand-profiles";

it("preserves the previous Studio on rollback and verifies every proposed capability on commit", async () => {
  const manifest = JSON.parse(await readFile(dir + "/manifest.json", "utf8"));
  const proposal = await readFile(dir + "/20261213001000_studio_brand_profiles.sql", "utf8");
  const inspect = await readFile("scripts/studio-memory/catalog.sql", "utf8");
  expect(proposal).toMatch(/^begin;[\s\S]+commit;\s*$/);
  const { db } = await fixture();
  try {
    const request = crypto.randomUUID();
    const retry = () => studio(db, "create_thread", { title: "Existing", topic: "creation" }, request);
    const existing = await retry();
    await db.exec(proposal.replace(/commit;\s*$/, "rollback;"));
    const prior = await db.query(`
      select to_regclass('public.studio_brand_profiles') as profiles,
             to_regprocedure('public.save_studio_brand(uuid,uuid,uuid,integer,jsonb)') as save,
             exists(select 1 from pg_attribute where attrelid='public.studio_threads'::regclass
               and attname='brand_id' and not attisdropped) as branded`);
    expect(prior.rows).toEqual([{ profiles: null, save: null, branded: false }]);
    expect(await retry()).toEqual(existing);

    await db.exec(proposal);
    expect(await retry()).toEqual(existing);
    const observed = async () =>
      (await db.query<{ capability: string }>(inspect)).rows.map((row) => row.capability).sort();
    expect(await observed()).toEqual([...manifest.capabilities].sort());

    // Deliberately break one grant in the in-memory fixture. A check of table
    // existence or of the text in manifest.json alone would miss this change.
    await db.exec("grant select on public.studio_brand_profiles to authenticated");
    const drift = await observed();
    expect(drift).toContain("grant:authenticated.public.studio_brand_profiles(select)");
    expect(drift).not.toContain("grant-removed:authenticated.public.studio_brand_profiles(select)");
  } finally {
    await db.close();
  }
}, 45000);
