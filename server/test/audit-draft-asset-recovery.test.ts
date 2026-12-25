// @vitest-environment node
import { expect, it } from "vitest";
import { openOriginalWorkflowFixture } from "./helpers/controlled-pilot-original-workflow.js";

const workspaceId = "00000000-0000-4000-8000-000000000201";
const creatorId = "00000000-0000-4000-8000-000000000202";
const missionId = "00000000-0000-4000-8000-000000000203";
const submissionId = "00000000-0000-4000-8000-000000000204";
const otherCreatorId = "00000000-0000-4000-8000-000000000205";
const checksum = "a".repeat(64);

it("recovers from abandoned and expired reservations without submitting a live grant or changing finalized bytes", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await db.query("insert into public.workspaces(id,slug,name) values($1,'asset-recovery-test','Asset recovery test')", [workspaceId]);
    await db.query("insert into auth.users(id) values($1),($2)", [creatorId, otherCreatorId]);
    await db.query("insert into public.creators(id,workspace_id) values($1,$3),($2,$3)", [creatorId, otherCreatorId, workspaceId]);
    await db.query(`
      insert into public.missions(id,workspace_id,slug,title,mission_type,status,creator_workflow_mode)
      values($1,$2,'recovery','Asset recovery','ugc','active','active_workspace')
    `, [missionId, workspaceId]);
    await db.query(`
      insert into public.mission_deliverable_templates(workspace_id,mission_id,title,platform,position,required)
      values($1,$2,'Draft','instagram',0,true)
    `, [workspaceId, missionId]);
    await db.query(`
      insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
      values($1,$2,$3,$4,'joined')
    `, [submissionId, workspaceId, missionId, creatorId]);
    await db.query("select public.create_mission_workflow($1)", [submissionId]);
    const workItem = (await db.query<{ id: string }>("select id from public.mission_work_items")).rows[0]!;
    const owner = [submissionId, creatorId, workspaceId, workItem.id];
    const reserve = async () => (await db.query<{ id: string; storage_object_path: string }>(`
      select * from public.create_active_mission_asset($1,$2,$3,$4,'draft.jpg','image/jpeg',100,'jpg',600)
    `, owner)).rows[0]!;
    const abandon = "select public.abandon_active_mission_asset($1,$2,$3,$4,$5,$6) as abandoned";
    const submit = "select public.submit_active_mission_draft($1,$2,$3,$4,0,'retry-after-failed-upload') as result";
    const failed = await reserve();
    await expect(db.query(submit, owner)).rejects.toThrow("assets_not_ready");
    expect((await db.query(abandon, [submissionId, otherCreatorId, workspaceId, workItem.id, failed.id, failed.storage_object_path])).rows)
      .toEqual([{ abandoned: false }]);
    expect((await db.query(abandon, [...owner, failed.id, failed.storage_object_path])).rows).toEqual([{ abandoned: true }]);

    const expired = [];
    for (let index = 0; index < 5; index++) expired.push((await reserve()).id);
    await db.query("update public.mission_draft_assets set upload_grant_expires_at=clock_timestamp()-interval '1 second' where id=any($1::uuid[])", [expired]);
    const replacement = await reserve();
    expect((await db.query("select count(*)::int as count from public.mission_draft_assets where id=any($1::uuid[]) and upload_state='deleted'", [expired])).rows)
      .toEqual([{ count: 5 }]);
    const finalOrphan = await reserve();
    await db.query("update public.mission_draft_assets set upload_grant_expires_at=clock_timestamp()-interval '1 second' where id=$1", [finalOrphan.id]);

    await db.query("insert into storage.objects(bucket_id,name,metadata) values('mission-draft-assets',$1,'{\"mimetype\":\"image/jpeg\",\"size\":100}')", [replacement.storage_object_path]);
    await db.query("select public.finalize_active_mission_asset($1,$2,$3,$4,$5,$6)", [...owner, replacement.id, checksum]);
    expect((await db.query("select upload_state from public.finalize_active_mission_asset($1,$2,$3,$4,$5,$6)", [...owner, replacement.id, checksum])).rows)
      .toEqual([{ upload_state: "ready" }]);
    await expect(db.query("select public.finalize_active_mission_asset($1,$2,$3,$4,$5,$6)", [...owner, replacement.id, "b".repeat(64)]))
      .rejects.toThrow("wrong_state");
    expect((await db.query(abandon, [...owner, replacement.id, replacement.storage_object_path])).rows).toEqual([{ abandoned: false }]);
    const result = await db.query<{ result: { version: { id: string } } }>(submit, owner);
    const versionId = result.rows[0]?.result.version.id;
    expect(versionId).toBeTruthy();
    expect((await db.query("select upload_state from public.mission_draft_assets where id=$1", [finalOrphan.id])).rows)
      .toEqual([{ upload_state: "deleted" }]);
    expect((await db.query("select mission_draft_version_id, checksum from public.mission_draft_assets where id=$1", [replacement.id])).rows)
      .toEqual([{ mission_draft_version_id: versionId, checksum }]);
    expect((await db.query(submit, owner)).rows).toMatchObject([{ result: { version: { id: versionId } } }]);
  } finally {
    await db.close();
  }
}, 30_000);
