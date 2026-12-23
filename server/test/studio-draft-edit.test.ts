// @vitest-environment node
import { Hono } from "hono";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Env } from "../app";
import { assistantRoutes } from "../routes/assistant";

const h = vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn()}));
vi.mock("../lib/supabase.js",()=>({serviceClient:()=>h,makeUserClient:()=>h}));
const chat=vi.fn();
const app=new Hono<Env>().use("*",async(c,next)=>{
  c.set("userId","owner");c.set("workspaceId","workspace");await next();
}).route("/",assistantRoutes({chat,embed:vi.fn()}));
const id="f8f72062-cfec-4c66-919d-009f46a18ad2";
const body={threadId:id,revision:4,requestId:crypto.randomUUID(),action:"translate",target:"English",passage:"你好",instruction:"Keep it friendly"};
const post=(value:unknown=body)=>app.request("/draft-edit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
let revision=4, owned=true, blocked=false;
const reads:Record<string,string>[]=[];
beforeEach(()=>{
  vi.stubEnv("STUDIO_THREADS","true");vi.clearAllMocks();
  revision=4;owned=true;blocked=false;reads.length=0;
  chat.mockResolvedValue({content:"Hello!",toolCalls:[]});
  h.rpc.mockImplementation(async name=>({data:name==="reserve_assistant_request"?{action:"reserved"}:true,error:null}));
  h.from.mockImplementation((table:string)=>{
    const filters:Record<string,string>={};reads.push(filters);
    const query={select:()=>query,eq:(key:string,value:string)=>{filters[key]=value;return query;},
      maybeSingle:async()=>({error:null,data:owned?{id,revision,title:"PRIVATE TITLE",initial_prompt:"OTHER PROMPT"}:null}),
      limit:async()=>({error:null,data:table==="studio_sources" && blocked ? [{integration:{model_allowed:false}}]:[]})};
    return query;
  });
});
afterEach(()=>vi.unstubAllEnvs());

it("uses only the selection and instructions, checks ownership and never saves a chat or brief",async()=>{
  const res=await post();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({suggestion:"Hello!"});
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(chat).toHaveBeenCalledOnce();
  const options=chat.mock.calls[0][0];
  expect(options.tools).toBeUndefined();
  expect(options.sessionId).toBe(id);
  expect(options.messages[0].content).toMatch(/English/);
  expect(options.messages[0].content).not.toContain("你好");
  expect(options.messages.at(-1).content).toContain("你好");
  expect(options.messages.at(-1).content).toContain("Keep it friendly");
  expect(JSON.stringify(options.messages)).not.toMatch(/PRIVATE TITLE|OTHER PROMPT/);
  expect(reads.length).toBeGreaterThanOrEqual(4);
  for (const filters of reads) expect(filters).toMatchObject({creator_id:"owner",workspace_id:"workspace"});
  expect(h.rpc.mock.calls.map(call=>call[0])).toEqual(["reserve_assistant_request","claim_assistant_request","mark_assistant_request_unknown"]);
  expect(JSON.stringify(h.rpc.mock.calls)).not.toMatch(/你好|Hello!|Keep it friendly/);
  expect(h.rpc.mock.calls[0][1].p_conversation).toBeNull();
});

it.each([
  {action:"shorten",target:"",rule:"shorter"},
  {action:"tone",target:"Professional",rule:"Professional"},
  {action:"platform",target:"Instagram",rule:"Instagram"},
])("handles $action as a text-only transformation",async({action,target,rule})=>{
  expect((await post({...body,action,target})).status).toBe(200);
  expect(chat.mock.calls[0][0].messages[0].content).toContain(rule);
});

it("blocks stale, foreign, unapproved integration, invalid and disabled requests before model processing",async()=>{
  expect((await post({...body,target:"unsafe"})).status).toBe(400);
  expect((await post({...body,passage:" ".repeat(100)})).status).toBe(400);
  expect((await post({...body,passage:"a".repeat(3001)})).status).toBe(400);
  owned=false;expect((await post()).status).toBe(404);
  owned=true;revision++;expect((await post()).status).toBe(409);
  revision--;blocked=true;expect((await post()).status).toBe(409);
  vi.stubEnv("STUDIO_THREADS","false");expect((await post()).status).toBe(404);
  expect(chat).not.toHaveBeenCalled();expect(h.rpc).not.toHaveBeenCalled();
});

it("honors the shared rate and duplicate-request limits",async()=>{
  h.rpc.mockResolvedValueOnce({error:{message:"RATE_LIMITED"}});
  expect((await post()).status).toBe(429);
  h.rpc.mockResolvedValueOnce({data:{action:"wait"}});
  expect((await post()).status).toBe(409);
  h.rpc.mockResolvedValueOnce({data:{action:"reserved"}}).mockResolvedValueOnce({data:false});
  expect((await post()).status).toBe(409);
  expect(chat).not.toHaveBeenCalled();
});

it("rejects a stale result and releases the claim after provider errors or tool requests",async()=>{
  chat.mockImplementationOnce(async()=>{revision++;return {content:"Stale text",toolCalls:[]};});
  expect((await post()).status).toBe(409);
  revision--;
  chat.mockRejectedValueOnce(new Error("PRIVATE PROVIDER ERROR"));
  const response=await post();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("PRIVATE");
  chat.mockResolvedValueOnce({content:"bad",toolCalls:[{name:"get_my_points"}]});
  expect((await post()).status).toBe(503);
  expect(h.rpc.mock.calls.filter(call=>call[0]==="mark_assistant_request_unknown")).toHaveLength(3);
});
