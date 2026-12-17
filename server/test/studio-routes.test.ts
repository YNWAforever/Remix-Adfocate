import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../app";
import { defaultBrand } from "../../src/lib/studio/brand";
const mock=vi.hoisted(()=>({rpc:vi.fn(),reads:[] as Array<{table:string;filters:Array<[string,unknown]>;selection:string}>,rows:{} as Record<string,unknown>,errors:[] as {code:string;message:string}[]}));
vi.mock("../lib/supabase",()=>{
  const from=(table:string)=>{
    const read={table,filters:[] as Array<[string,unknown]>,selection:""};mock.reads.push(read);
    const filter = (key:string,value:unknown)=>{read.filters.push([key,value]);return q;};
    const write:{values?:Record<string,unknown>}={};
    const q={select:(fields:string)=>{read.selection=fields;return q;},eq:filter,is:filter,
      ilike:(key:string,value:unknown)=>{read.filters.push([`${key}.ilike`,value]);return q;},
      order:()=>q,range:()=>q,limit:()=>q,maybeSingle:()=>q,
      update:(values:Record<string,unknown>)=>{write.values=values;return q;},
      then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({
        data:write.values&&mock.rows[table]&&typeof mock.rows[table]==="object"
          ? {...(mock.rows[table] as Record<string,unknown>),...write.values}
          : mock.rows[table]??null,
        error:mock.errors.shift()??null,
      }).then(resolve)};return q;
  };
  return {serviceClient:()=>({rpc:mock.rpc,from}),makeUserClient:()=>({from})};
});
import { studioRoutes } from "../routes/studio";
import { publicRoutes } from "../routes/public";
const actor="00000000-0000-4000-8000-000000000011",workspace="00000000-0000-4000-8000-000000000001";
const app=new Hono<Env>().use("*",async(c,next)=>{c.set("userId",actor);c.set("workspaceId",workspace);await next();}).route("/studio",studioRoutes).route("/public",publicRoutes);
beforeEach(()=>{vi.stubEnv("STUDIO_THREADS","true");vi.stubEnv("PUBLIC_MISSION_PREVIEW","true");mock.rpc.mockReset();mock.reads=[];mock.rows={};mock.errors=[];});
afterEach(()=>vi.unstubAllEnvs());
it("disabled rollout never reads private studio storage",async()=>{
  vi.stubEnv("STUDIO_THREADS","false");expect((await app.request("/studio/threads")).status).toBe(404);expect(mock.reads).toEqual([]);
});
const missingBrandColumn = { code: "42703", message: "column studio_threads.brand_id does not exist" };
it("lists a brand's saved briefs without disclosing content, private sources or prompts",async()=>{
  const brand=crypto.randomUUID();
  const item={id:"cafe",title:"Coffee",brand_id:brand,initial_prompt:"private",studio_briefs:[{version:2,created_at:"2026-12-01",sections:["hidden"]}]};
  mock.rows.studio_threads=[item];
  const response=await app.request("/studio/library?brand="+brand);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({entries:[{id:"cafe",title:"Coffee",version:2,savedAt:"2026-12-01"}],nextPage:null});
  expect(mock.reads[0].selection).toContain("studio_briefs!inner(version,created_at)");
  expect(mock.reads[0].filters).toEqual(expect.arrayContaining([
    ["creator_id",actor],["workspace_id",workspace],["brand_id",brand],["studio_briefs.creator_id",actor],["studio_briefs.workspace_id",workspace],
  ]));
  mock.rows.studio_threads=[{...item,brand_id:null}];
  expect((await app.request("/studio/library?brand="+brand)).status).toBe(409);
});
it("keeps the library available on the current schema and rejects cross-brand fallbacks",async()=>{
  mock.errors.push(missingBrandColumn);
  mock.rows.studio_threads=Array.from({length:31},(_,i)=>({id:String(i),title:"Tea",studio_briefs:[{version:1,created_at:"2026-11-01"}]}));
  const page=await (await app.request("/studio/library")).json();
  expect(page.entries).toHaveLength(30);
  expect(page.nextPage).toBe(1);
  mock.errors.push(missingBrandColumn);
  expect((await app.request("/studio/library?brand="+crypto.randomUUID())).status).toBe(404);
  expect(mock.reads).toHaveLength(3);
  expect((await app.request("/studio/library?brand=wrong")).status).toBe(400);
  expect(mock.reads).toHaveLength(3);
});
it("searches saved briefs within the active brand and escapes LIKE wildcards",async()=>{
  const brand=crypto.randomUUID();
  mock.rows.studio_threads=[];
  const search="50%_\\tea";
  const response=await app.request(`/studio/library?brand=${brand}&page=1&q=${encodeURIComponent(search)}`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({entries:[],nextPage:null});
  expect(mock.reads).toHaveLength(1);
  expect(mock.reads[0].filters).toContainEqual(["creator_id",actor]);
  expect(mock.reads[0].filters).toContainEqual(["workspace_id",workspace]);
  expect(mock.reads[0].filters).toContainEqual(["brand_id",brand]);
  expect(mock.reads[0].filters).toContainEqual(["title.ilike","%50\\%\\_\\\\tea%"]);
});
it("rejects invalid saved-brief searches before reading private outputs",async()=>{
  expect((await app.request("/studio/library?q="+encodeURIComponent("x".repeat(73)))).status).toBe(400);
  expect((await app.request("/studio/library?q=%00")).status).toBe(400);
  expect(mock.reads).toHaveLength(0);
});
it("applies saved-brief search to the legacy personal library without weakening brand checks",async()=>{
  mock.errors.push(missingBrandColumn);
  mock.rows.studio_threads=[];
  const response=await app.request("/studio/library?q=tea");
  expect(response.status).toBe(200);
  expect(mock.reads).toHaveLength(2);
  expect(mock.reads[1].filters).toContainEqual(["creator_id",actor]);
  expect(mock.reads[1].filters).toContainEqual(["workspace_id",workspace]);
  expect(mock.reads[1].filters).toContainEqual(["title.ilike","%tea%"]);
});
it.each(["42P01", "PGRST205"])("reports missing profiles without disabling chat (%s)",async code=>{
  mock.errors.push({ code, message: "Could not find the table 'public.studio_brand_profiles'" });
  const response=await app.request("/studio/brands");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({available:false,brands:[]});
});
it("uses the owner-scoped personal history on the old schema and projects only summary fields",async()=>{
  mock.errors.push(missingBrandColumn);
  mock.rows.studio_threads=[{id:"example",title:"Tea",creator_id:actor,initial_prompt:"Private prompt",other:"internal"}];
  const response=await app.request("/studio/threads");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({threads:[{id:"example",title:"Tea"}],nextPage:null});
  expect(mock.reads[0].filters).toContainEqual(["brand_id",null]);
  expect(mock.reads[1].filters).toEqual([["creator_id",actor],["workspace_id",workspace]]);
});
it("searches all owned chats in the active brand and escapes LIKE wildcards",async()=>{
  const brand=crypto.randomUUID();
  mock.rows.studio_threads=[];
  const search="50%_\\tea";
  const response=await app.request(`/studio/threads?brand=${brand}&page=2&q=${encodeURIComponent(search)}`);
  expect(response.status).toBe(200);
  expect(mock.reads).toHaveLength(1);
  expect(mock.reads[0].filters).toContainEqual(["creator_id",actor]);
  expect(mock.reads[0].filters).toContainEqual(["workspace_id",workspace]);
  expect(mock.reads[0].filters).toContainEqual(["brand_id",brand]);
  expect(mock.reads[0].filters).toContainEqual(["title.ilike","%50\\%\\_\\\\tea%"]);
});
it("rejects overlong or control-character chat searches before reading private history",async()=>{
  expect((await app.request("/studio/threads?q="+encodeURIComponent("x".repeat(73)))).status).toBe(400);
  expect((await app.request("/studio/threads?q=%00")).status).toBe(400);
  expect(mock.reads).toHaveLength(0);
});
it("applies chat search to the legacy personal history without weakening brand checks",async()=>{
  mock.errors.push(missingBrandColumn);
  mock.rows.studio_threads=[];
  const response=await app.request("/studio/threads?q=tea");
  expect(response.status).toBe(200);
  expect(mock.reads).toHaveLength(2);
  expect(mock.reads[1].filters).toContainEqual(["creator_id",actor]);
  expect(mock.reads[1].filters).toContainEqual(["workspace_id",workspace]);
  expect(mock.reads[1].filters).toContainEqual(["title.ilike","%tea%"]);
});
it("returns only the thread fields needed by its owner on the old schema",async()=>{
  const id=crypto.randomUUID();
  mock.rows.studio_threads={id,title:"Tea",initial_prompt:"My opening",creator_id:actor,other:"internal"};
  const response=await app.request("/studio/threads/"+id);
  expect(response.status).toBe(200);
  expect((await response.json()).thread).toEqual({id,title:"Tea",initial_prompt:"My opening"});
});

it("renames an owned thread and rejects malformed titles or missing rows",async()=>{
  const id=crypto.randomUUID();
  mock.rows.studio_threads={id,title:"Tea",creator_id:actor,workspace_id:workspace};
  const request=(body:unknown)=>app.request("/studio/threads/"+id+"/title",{method:"PUT",body:typeof body==="string"?body:JSON.stringify(body)});
  expect((await request({title:"   "})).status).toBe(400);
  expect((await request({title:"x".repeat(73)})).status).toBe(400);
  expect((await request({title:"line\nbreak"})).status).toBe(400);
  expect((await request("not json")).status).toBe(400);
  const ok=await request({title:"  Fresh title  "});
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({id,title:"Fresh title"});
  mock.rows.studio_threads=null;
  expect((await request({title:"Fresh title"})).status).toBe(404);
  expect((await app.request("/studio/threads/not-a-uuid/title",{method:"PUT",body:JSON.stringify({title:"x"})})).status).toBe(404);
});
it("never falls through to another brand during a schema transition",async()=>{
  mock.errors.push(missingBrandColumn);
  mock.rows.studio_threads=[{brand_id:crypto.randomUUID(),title:"Other brand"}];
  const named=await app.request("/studio/threads?brand="+crypto.randomUUID());
  expect(named.status).toBe(404);
  expect(mock.reads).toHaveLength(1);
  mock.errors.push(missingBrandColumn);
  const crossed=await app.request("/studio/threads");
  expect(crossed.status).toBe(409);
  expect(await crossed.text()).not.toContain("Other brand");
});
it.each(["/studio/threads","/studio/brands"])("does not retry permission errors as legacy reads on %s",async path=>{
  mock.errors.push({code:"42501",message:"permission denied for studio_brand_profiles or brand_id"});
  const response=await app.request(path);
  expect(response.status).toBe(503);
  expect(mock.reads).toHaveLength(1);
});
it("keeps brand reads, writes and named chat creation scoped to the signed-in owner", async () => {
  const brand = { ...defaultBrand, id: crypto.randomUUID(), profile: { ...defaultBrand.profile, name: "Tea" } };
  mock.rows.studio_brand_profiles = [{ ...defaultBrand, id: actor }, brand];
  const response = await app.request("/studio/brands");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ brands: [defaultBrand, brand] });
  expect(mock.reads[0].filters).toEqual([["creator_id",actor],["workspace_id",workspace]]);
  mock.rpc.mockResolvedValue({ data: brand, error: null });
  const write = await app.request("/studio/brands", { method: "PUT", body: JSON.stringify({ ...brand, creatorId: "forged", workspaceId: "forged" }) });
  expect(write.status).toBe(200);
  expect(mock.rpc).toHaveBeenCalledWith("save_studio_brand", {
    p_workspace: workspace, p_creator: actor, p_brand: brand.id, p_revision: 0, p_profile: brand.profile,
  });
  const payload = { brandId: brand.id, title: "Tea launch", topic: "creation" };
  const requestId = crypto.randomUUID();
  await app.request("/studio/commands", { method: "POST", body: JSON.stringify({ requestId, action: "create_thread", payload }) });
  expect(mock.rpc).toHaveBeenCalledWith("create_studio_brand_thread", {
    p_workspace: workspace, p_creator: actor, p_request: requestId, p_payload: payload,
  });
  mock.rows.studio_threads = [];
  await app.request("/studio/threads?brand=" + brand.id);
  expect(mock.reads.at(-1)?.filters).toEqual([["creator_id",actor],["workspace_id",workspace],["brand_id",brand.id]]);
});
it("refuses malformed preferences before invoking storage and surfaces a conflicting save", async () => {
  for (const body of ["{}", "null", "bad json", JSON.stringify({ ...defaultBrand, profile: { ...defaultBrand.profile, memories: [null] } })]) {
    expect((await app.request("/studio/brands", { method:"PUT", body })).status).toBe(400);
  }
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.rpc.mockResolvedValue({ error: { message: "STALE_BRAND" } });
  expect((await app.request("/studio/brands", { method:"PUT", body:JSON.stringify(defaultBrand) })).status).toBe(409);
});
it("binds commands to authenticated middleware identity, not payload claims",async()=>{
  mock.rpc.mockResolvedValue({data:{id:"thread"},error:null});const requestId=crypto.randomUUID();
  const response=await app.request("/studio/commands",{method:"POST",body:JSON.stringify({requestId,action:"create_thread",creatorId:"forged",workspaceId:"forged",payload:{title:"Hello",topic:"creation"}})});
  expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(mock.rpc).toHaveBeenCalledWith("studio_command",expect.objectContaining({p_creator:actor,p_workspace:workspace,p_request:requestId}));
});
it("owner-missing threads stop before reading any sources, outputs or messages",async()=>{
  expect((await app.request(`/studio/threads/${crypto.randomUUID()}`)).status).toBe(404);
  expect(mock.reads).toHaveLength(1);expect(mock.reads[0].filters).toEqual(expect.arrayContaining([["creator_id",actor],["workspace_id",workspace]]));
});
it("rejects invalid manual coverage before the database command",async()=>{
  const response=await app.request("/studio/commands",{method:"POST",body:JSON.stringify({requestId:crypto.randomUUID(),action:"add_source",payload:{region:"US",language:"en"}})});
  expect(response.status).toBe(400);expect(mock.rpc).not.toHaveBeenCalled();
});
it("requires publisher opt-in and projects only safe public mission fields",async()=>{
  mock.rows={workspaces:{id:workspace},missions:[{slug:"tea",title:"Tea",status:"active",points_reward:400,required_level:"L0",deadline:null,description:"private",cash_reward:900,creator_id:actor}]};
  const response=await app.request("/public/missions?workspace=demo");expect(await response.json()).toEqual({missions:[{slug:"tea",title:"Tea",points:400,level:"L0",deadline:null}]});
  expect(mock.reads[1].filters).toEqual(expect.arrayContaining([["workspace_id",workspace],["public_preview_enabled",true],["status","active"]]));
  expect(mock.reads[1].selection).not.toContain("*");
});
