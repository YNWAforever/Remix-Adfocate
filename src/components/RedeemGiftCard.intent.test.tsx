import { afterAll,afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { cleanup,fireEvent,render,screen } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory,createRootRoute,createRoute,createRouter,Outlet,RouterProvider } from "@tanstack/react-router";
import { randomUUID } from "node:crypto";
import { writeFileSync,existsSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
const state=vi.hoisted(()=>({owner:"creator-a",sdk:0,afterSession:null as null|(()=>void)}));
vi.mock("@supabase/supabase-js",()=>({createClient:()=>{state.sdk++;throw new Error("Real SDK forbidden");}}));
vi.mock("@/lib/supabase",()=>({supabase:{auth:{getSession:async()=>{const owner=state.owner,after=state.afterSession;state.afterSession=null;after?.();return{data:{session:{access_token:`offline-${owner}`,token_type:"bearer",expires_in:3600,refresh_token:"offline-nonrefresh",user:{id:owner,aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-10-25T00:00:00Z"}}},error:null};}}}}));
import { RedeemGiftCard } from "./RedeemGiftCard";
import { I18nProvider } from "../lib/i18n";
import { setWorkspaceSlug } from "../lib/api";
import { Route as GiftsRoute } from "../routes/_app.creator.rewards.index";
import { Route as HistoryRoute } from "../routes/_app.creator.rewards.history";
const gift={id:"00000000-0000-4000-8000-000000000010",name:"Offline gift",points_cost:50,stock_remaining:4,gift_type:"voucher",status:"available"};
const saved={id:"00000000-0000-4000-8000-000000000100",gift_id:gift.id,code:"A-ONE",points_spent:50,status:"fulfilled",created_at:"2026-10-25T00:00:00Z"};
const unavailable="Unable to safely retry this redemption. Check your history before starting another.";
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
let storage:Map<string,string>,denyStorage:boolean,originalStorage:PropertyDescriptor|undefined;
let requests:Array<{body:{gift_id:string;client_request_id?:string};authorization:string|null;workspace:string|null}>;
let replies:Array<{kind:"lost"|"ok"|"conflict"|"soldout";code?:string}>;
let clients:QueryClient[];
let reads:string[];
const observations:unknown[]=[];
function mount(){const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});clients.push(qc);render(<QueryClientProvider client={qc}><I18nProvider><RedeemGiftCard gift={gift} balance={200}/></I18nProvider></QueryClientProvider>);}
function mountExhaustedCatalog(){
  const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});clients.push(qc);
  const root=createRootRoute({component:Outlet});const tree=root.addChildren([createRoute({getParentRoute:()=>root,path:"/creator/rewards",component:GiftsRoute.options.component}),createRoute({getParentRoute:()=>root,path:"/creator/rewards/history",component:HistoryRoute.options.component})]);
  const router=createRouter({routeTree:tree,history:createMemoryHistory({initialEntries:["/creator/rewards"]})});render(<QueryClientProvider client={qc}><I18nProvider><RouterProvider router={router}/></I18nProvider></QueryClientProvider>);
}
async function open(){fireEvent.click(await screen.findByRole("button",{name:"Redeem"}));expect(await screen.findByRole("dialog")).toBeVisible();}
function confirm(){fireEvent.click(screen.getByRole("button",{name:"Confirm"}));}
beforeEach(()=>{
  storage=new Map();denyStorage=false;requests=[];reads=[];replies=[];clients=[];state.owner="creator-a";state.sdk=0;state.afterSession=null;localStorage.setItem("lang","en");setWorkspaceSlug("offline-c33");
  originalStorage=Object.getOwnPropertyDescriptor(window,"sessionStorage");Object.defineProperty(window,"sessionStorage",{configurable:true,value:{getItem:(k:string)=>{if(denyStorage)throw new Error("Scripted storage unavailable");return storage.get(k)??null;},setItem:(k:string,v:string)=>{if(denyStorage)throw new Error("Scripted storage unavailable");storage.set(k,v);},removeItem:(k:string)=>{if(denyStorage)throw new Error("Scripted storage unavailable");storage.delete(k);}}});
  vi.stubGlobal("crypto",{randomUUID});
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init?:RequestInit)=>{
    if((init?.method??"GET")==="GET"){
      const path=String(input);reads.push(path);
      const bodies:Record<string,unknown>={"/api/wallet/points":{balance:150,available_to:null},"/api/redemption/gifts":{gifts:[{...gift,description:"Offline readback",category:"test",image_url:null,stock_remaining:0}]},"/api/redemption/history":{redemptions:[{id:saved.id,code:saved.code,points_spent:saved.points_spent,status:saved.status,created_at:saved.created_at,redemption_gifts:{name:gift.name}}]}};
      expect(Object.hasOwn(bodies,path)).toBe(true);return new Response(JSON.stringify(bodies[path]),{status:200});
    }
    expect(String(input)).toBe("/api/redemption/redeem");expect(init?.method).toBe("POST");const body=JSON.parse(String(init?.body));requests.push({body,authorization:new Headers(init?.headers).get("Authorization"),workspace:new Headers(init?.headers).get("X-Workspace-Slug")});
    const reply=replies.shift();expect(reply).toBeDefined();if(reply!.kind==="lost")throw new TypeError("Scripted lost HTTP response after unknown server outcome");
    if(reply!.kind==="conflict")return new Response(JSON.stringify({code:"request_conflict",error:"request_conflict"}),{status:409});
    if(reply!.kind==="soldout")return new Response(JSON.stringify({code:"out_of_stock",error:"out_of_stock"}),{status:409});
    return new Response(JSON.stringify({...saved,code:reply!.code??saved.code}),{status:200});
  });
});
afterEach(async()=>{observations.push({test:expect.getState().currentTestName,requests,reads,storedIntents:[...storage.entries()],realSdkClients:state.sdk});cleanup();for(const c of clients){await c.cancelQueries();c.clear();}if(originalStorage)Object.defineProperty(window,"sessionStorage",originalStorage);vi.unstubAllGlobals();expect(state.sdk).toBe(0);});
afterAll(()=>{if(!process.env.REDEMPTION_READBACK)return;const out=resolve(process.env.REDEMPTION_READBACK);expect(out.startsWith(resolve("docs/verification/D19-redemption-replay-20261026"))).toBe(true);expect(existsSync(out)).toBe(false);writeFileSync(out,JSON.stringify({scope:"Actual component/hook/apiFetch with scripted sessions/HTTP/sessionStorage; no SDK/SQL/target/provider/browser",observations},null,2)+"\n");});
describe("UC-C33 actual redemption component/hook preserves a single unacknowledged intent",()=>{
  it("manual retry after a lost response keeps the exact UUID and gift input",async()=>{
    replies=[{kind:"lost"},{kind:"ok"}];mount();await open();confirm();expect(await screen.findByText("Redemption failed. Please try again.")).toBeVisible();
    expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));confirm();expect(await screen.findByText("A-ONE")).toBeVisible();expect(requests).toHaveLength(2);expect(requests[1].body).toEqual(requests[0].body);
  });
  it("closing and reopening an unknown result preserves the request",async()=>{
    replies=[{kind:"lost"},{kind:"ok"}];mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");fireEvent.click(screen.getByRole("button",{name:"Cancel"}));await open();confirm();await screen.findByText("A-ONE");expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body).toEqual(requests[0].body);
  });
  it("a page/component reload keeps the same tab/owner/workspace/gift intent until acknowledged",async()=>{
    replies=[{kind:"lost"},{kind:"ok"}];mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");cleanup();mount();await open();confirm();await screen.findByText("A-ONE");expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body).toEqual(requests[0].body);
  });
  it("acknowledging a confirmed code allows a deliberate new intent",async()=>{
    replies=[{kind:"ok",code:"A-ONE"},{kind:"ok",code:"A-TWO"}];mount();await open();confirm();await screen.findByText("A-ONE");fireEvent.click(screen.getByRole("button",{name:"Done"}));await open();confirm();await screen.findByText("A-TWO");expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body.client_request_id).not.toBe(requests[0].body.client_request_id);
  });
  it("an account switch does not reuse another recipient's pending intent",async()=>{
    replies=[{kind:"lost"},{kind:"lost"},{kind:"ok"}];mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");cleanup();state.owner="creator-b";mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");cleanup();state.owner="creator-a";mount();await open();confirm();await screen.findByText("A-ONE");
    expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body.client_request_id).not.toBe(requests[0].body.client_request_id);expect(requests[2].body).toEqual(requests[0].body);expect(requests[1].authorization).toBe("Bearer offline-creator-b");
  });
  it("unavailable intent storage fails before a POST and offers history while retaining the gift",async()=>{
    denyStorage=true;replies=[{kind:"ok"}];mount();await open();confirm();expect(await screen.findByText(unavailable)).toBeVisible();expect(screen.getByRole("link",{name:"Redemption History"})).toHaveAttribute("href","/creator/rewards/history");expect(screen.getByRole("dialog")).toHaveTextContent("Offline gift");expect(requests).toHaveLength(0);
  });
  it("a request conflict retains the same intent and exposes a safe history recovery path",async()=>{
    replies=[{kind:"conflict"},{kind:"ok"}];mount();await open();confirm();expect(await screen.findByText(unavailable)).toBeVisible();expect(screen.getByRole("link",{name:"Redemption History"})).toHaveAttribute("href","/creator/rewards/history");confirm();await screen.findByText("A-ONE");expect(requests[0].body.client_request_id).toEqual(expect.stringMatching(uuid));expect(requests[1].body).toEqual(requests[0].body);
  });
  it("says the reward sold out, and that no points were used, when the pool runs out",async()=>{
    replies=[{kind:"soldout"}];mount();await open();confirm();expect(await screen.findByText("This reward has just sold out. No points were used.")).toBeVisible();expect(screen.queryByText("Redemption failed. Please try again.")).toBeNull();
  });
  it("a corrupt unconfirmed intent cannot silently become a new debit request",async()=>{
    replies=[{kind:"lost"}];mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");cleanup();storage.set([...storage.keys()][0],"{corrupt");mount();await open();confirm();expect(await screen.findByText(unavailable)).toBeVisible();expect(requests).toHaveLength(1);
  });
  it("a failed acknowledgement keeps the known code visible until storage recovers",async()=>{
    replies=[{kind:"ok",code:"A-ONE"},{kind:"ok",code:"A-TWO"}];mount();await open();confirm();await screen.findByText("A-ONE");denyStorage=true;fireEvent.click(screen.getByRole("button",{name:"Done"}));expect(await screen.findByText(unavailable)).toBeVisible();expect(screen.getByText("A-ONE")).toBeVisible();expect(requests).toHaveLength(1);denyStorage=false;fireEvent.click(screen.getByRole("button",{name:"Done"}));await open();confirm();await screen.findByText("A-TWO");expect(requests[1].body.client_request_id).not.toBe(requests[0].body.client_request_id);
  });
  it("pins the authorized owner and workspace snapshot despite a subsequent session/navigation change",async()=>{
    replies=[{kind:"ok"}];state.afterSession=()=>{state.owner="creator-b";setWorkspaceSlug("other-workspace");};mount();await open();confirm();expect(await screen.findByText("Your account or workspace changed. Check the redemption in the original account before retrying.")).toBeVisible();expect(screen.queryByText("A-ONE")).not.toBeInTheDocument();expect(requests[0].authorization).toBe("Bearer offline-creator-a");expect(requests[0].workspace).toBe("offline-c33");expect(storage.size).toBe(1);
  });
  it("after reload with exhausted stock the existing history entry recovers the saved code without another POST",async()=>{
    replies=[{kind:"lost"}];mount();await open();confirm();await screen.findByText("Redemption failed. Please try again.");cleanup();mountExhaustedCatalog();expect(await screen.findByRole("button",{name:"Sold Out"})).toBeDisabled();
    fireEvent.click(screen.getByRole("link",{name:"Redemption History"}));expect(await screen.findByText(/A-ONE/)).toBeVisible();expect(screen.getByText("Offline gift")).toBeVisible();expect(requests).toHaveLength(1);expect(reads).toContain("/api/redemption/history");expect(storage.size).toBe(1);
  });
});
