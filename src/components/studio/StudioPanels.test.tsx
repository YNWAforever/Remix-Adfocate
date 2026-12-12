import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { StudioReview } from "@/lib/studio/review";
import { createReviewClient } from "@/studio-review/sample";
import { destinationGroups } from "./StudioShell";
import { StudioWorkspace } from "./StudioWorkspace";
import type { StudioThread } from "@/lib/studio/types";
import { extendDraft } from "./studioActions";

const h=vi.hoisted(()=>({navigate:vi.fn()}));
vi.mock("@tanstack/react-router",()=>({
  useBlocker:()=>{},useNavigate:()=>h.navigate,
  Link:({children,to,search,onClick,...props}:{children:ReactNode;to:string;search?:{c?:string};onClick?:()=>void;activeOptions?:unknown})=>{
    delete props.activeOptions;
    return <a {...props} href={to+(search?.c?"?c="+search.c:"")} onClick={onClick}>{children}</a>;
  },
}));
vi.mock("@/lib/i18n",()=>({useI18n:()=>({lang:"zh",t:(key:string)=>key})}));
vi.mock("@/lib/api", async original=>({
  ...await original<typeof import("@/lib/api")>(),
  apiFetch:async(path:string)=>{
    if (path==="/me") return {id:"creator",display_name:"Creator",level:"L1",xp:900};
    if (path==="/missions/my") return {submissions:[]};
    if (path==="/missions") return {missions:[]};
    if (path==="/studio/brands") return {available:false,brands:[]};
    if (path.startsWith("/studio/threads?")) return {threads:[],nextPage:null};
    if (path==="/wallet/points") return {balance:0};
    if (path==="/notifications/unread-count") return {count:0};
    throw Error("Unexpected request "+path);
  },
}));

const dialogs=HTMLDialogElement.prototype;
const savedOpen=Object.getOwnPropertyDescriptor(dialogs,"showModal");
const savedClose=Object.getOwnPropertyDescriptor(dialogs,"close");
beforeEach(()=>{
  h.navigate.mockReset();
  Object.defineProperties(dialogs,{
    showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true;}},
    close:{configurable:true,value(this:HTMLDialogElement){this.open=false;}},
  });
});
afterEach(()=>{
  cleanup();
  if(savedOpen) Object.defineProperty(dialogs,"showModal",savedOpen); else Reflect.deleteProperty(dialogs,"showModal");
  if(savedClose) Object.defineProperty(dialogs,"close",savedClose); else Reflect.deleteProperty(dialogs,"close");
  vi.restoreAllMocks();
});

function mount(review: ReturnType<typeof createReviewClient> | null, threadId?:string) {
  const queryClient = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  return render(<QueryClientProvider client={queryClient}><StudioReview.Provider value={review}>
    <StudioWorkspace threadId={threadId}/>
  </StudioReview.Provider></QueryClientProvider>);
}
const rail=()=>within(screen.getByRole("navigation",{name:"創作者工具"}));
const panel=()=>within(screen.getByRole("dialog"));
const open=(name: string | RegExp)=>fireEvent.click(rail().getByRole("button",{name}));
const close=()=>fireEvent.click(panel().getByRole("button",{name:"關閉"}));

describe("Creator Studio feature access",()=>{
  it("keeps every connected creator destination and zero-point balances available from the studio",async()=>{
    mount(null);
    await screen.findByRole("button",{name:"可用積分 0"});
    open("更多功能");
    for(const [,,links] of destinationGroups.slice(1)) {
      for(const [path,zh] of links) expect(panel().getByRole("link",{name:zh})).toHaveAttribute("href",path);
    }
    expect(screen.getByRole("navigation",{name:"手機導覽"})).toBeInTheDocument();
    expect(panel().getByRole("button",{name:"通知"})).toBeVisible();
  });

  it("searches the real mission control, adds an editable question and preserves earlier text without submitting",async()=>{
    const client=createReviewClient();
    const send=vi.spyOn(client,"reply");
    mount(client);
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    fireEvent.change(draft,{target:{value:"用廣東話"}});
    open("找任務");
    fireEvent.change(await panel().findByRole("searchbox"),{target:{value:"咖啡"}});
    expect(panel().queryByText(/City walk/)).toBeNull();
    fireEvent.click(panel().getByRole("button",{name:"帶入對話"}));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((draft as HTMLTextAreaElement).value).toContain("用廣東話\n");
    expect((draft as HTMLTextAreaElement).value).toContain("咖啡店");
    expect(screen.getByRole("combobox",{name:"任務（可選）"})).toHaveValue("cafe");
    expect(h.navigate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps one draft while checking work, progress, notifications and the image workspace",async()=>{
    const client=createReviewClient();
    const live=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("Network forbidden"));
    mount(client);
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    fireEvent.change(draft,{target:{value:"我的想法"}});
    fireEvent.click(await screen.findByRole("button",{name:/繼續任務/}));
    expect(panel().getByText(/Café visit/)).toBeVisible();
    fireEvent.click(panel().getByRole("button",{name:/全部/}));
    expect(panel().getByText(/Tasting notes/)).toBeVisible();
    close();
    open("成長與獎賞");
    expect(await panel().findByText(/Dessert voucher/)).toBeVisible();
    expect(panel().getByText("差 150 分")).toBeVisible();
    close();
    fireEvent.click(screen.getByRole("button",{name:"通知"}));
    expect(await panel().findByText("app.notif.application_accepted.title")).toBeVisible();
    close();
    fireEvent.click(screen.getByRole("button",{name:"圖片與文案"}));
    fireEvent.change(panel().getByLabelText("圖片畫面描述"),{target:{value:"咖啡杯的近鏡"}});
    fireEvent.click(panel().getByRole("button",{name:"將描述加入對話"}));
    expect(draft).toHaveValue("我的想法\n咖啡杯的近鏡");
    expect(live).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("previews saved versions in the current brand and leaves the conversation untouched",async()=>{
    const client=createReviewClient();
    const post=(action:string,payload:object)=>({method:"POST",body:JSON.stringify({action,payload})});
    const {result}=await client.request<{result:StudioThread}>("/studio/commands",post("create_thread",{title:"My reel",topic:"creation",initialPrompt:""}));
    for(const revision of [0,1]) {
      await client.request("/studio/commands",post("save_brief",{threadId:result.id,revision,sections:[{id:"first",sourceIds:[],text:"Script "+revision}]}));
    }
    mount(client);
    await screen.findByRole("textbox",{name:"想問甚麼？"});
    open("作品庫");
    fireEvent.click(await panel().findByRole("button",{name:/My reel/}));
    expect(await panel().findByText("Script 1")).toBeVisible();
    const versions=panel().getByRole("combobox",{name:"版本"}) as HTMLSelectElement;
    fireEvent.change(versions,{target:{value:versions.options[1].value}});
    expect(panel().getByText("Script 0")).toBeVisible();
    expect(panel().getByRole("link",{name:"開啟原對話"})).toHaveAttribute("href","/creator?c="+result.id);
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("will not truncate a draft to make a tool fit",()=>{
    expect(extendDraft("x".repeat(3998),"ab")).toBeNull();
    expect(extendDraft("x".repeat(3997),"ab")).toHaveLength(4000);
  });

  it("uses tools in a running conversation without changing its id or sending another turn",async()=>{
    const client=createReviewClient();
    const {result}=await client.request<{result:StudioThread}>("/studio/commands",{method:"POST",body:JSON.stringify({
      action:"create_thread",payload:{title:"My chat",topic:"creation",initialPrompt:""},
    })});
    const send=vi.spyOn(client,"reply");
    mount(client,result.id);
    const draft=await screen.findByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"先試試"}});
    open("創作工具");
    fireEvent.click(panel().getByRole("button",{name:"把靈感變成拍攝簡報"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect((draft as HTMLTextAreaElement).value).toContain("先試試\n幫我整理");
    expect(h.navigate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
