import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { StudioReview } from "@/lib/studio/review";
import { createReviewClient } from "@/studio-review/sample";
import { destinationGroups } from "./StudioShell";
import { StudioWorkspace } from "./StudioWorkspace";
import type { StudioDetail, StudioThread } from "@/lib/studio/types";
import { extendDraft } from "./studioActions";

const h=vi.hoisted(()=>({navigate:vi.fn(), lang:"zh"}));
vi.mock("@tanstack/react-router",()=>({
  useBlocker:()=>{},useNavigate:()=>h.navigate,
  Link:({children,to,search,onClick,...props}:{children:ReactNode;to:string;search?:{c?:string;resume?:string};onClick?:()=>void;activeOptions?:unknown})=>{
    delete props.activeOptions;
    return <a {...props} href={to+(search?.c?"?c="+search.c+(search.resume?"&resume="+search.resume:""):"")} onClick={onClick}>{children}</a>;
  },
}));
vi.mock("@/lib/i18n",()=>({useI18n:()=>({lang:h.lang,t:(key:string)=>key})}));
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
  h.lang="zh";
  h.navigate.mockReset();
  Object.defineProperties(dialogs,{
    showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true;}},
    close:{configurable:true,value(this:HTMLDialogElement){this.open=false;}},
  });
});
afterEach(()=>{
  cleanup();
  sessionStorage.clear();
  if(savedOpen) Object.defineProperty(dialogs,"showModal",savedOpen); else Reflect.deleteProperty(dialogs,"showModal");
  if(savedClose) Object.defineProperty(dialogs,"close",savedClose); else Reflect.deleteProperty(dialogs,"close");
  vi.restoreAllMocks();
});

it("pre-fills the composer from a saved brief handed to the new chat", async () => {
  sessionStorage.setItem("studio.reuseBrief", "Reuse this brief\n\n1. First section");
  mount(createReviewClient());
  const textbox = await screen.findByRole("textbox", { name: "想問甚麼？" });
  await waitFor(() => expect(textbox).toHaveValue("Reuse this brief\n\n1. First section"));
  expect(sessionStorage.getItem("studio.reuseBrief")).toBeNull();
});

it("keeps a quickly opened library brief expanded when the search has not changed", async () => {
  const client = createReviewClient();
  const post = (action: string, payload: object) => ({ method: "POST", body: JSON.stringify({action,payload}) });
  const {result} = await client.request<{result:StudioThread}>("/studio/commands", post("create_thread", {title:"Weekend café",topic:"creation"}));
  await client.request("/studio/commands", post("save_brief", {threadId:result.id,revision:0,sections:[{id:"a",text:"Keep open",sourceIds:[]}]}));
  mount(client);
  await screen.findByRole("textbox", {name:"想問甚麼？"});
  vi.useFakeTimers();
  try {
    open("作品庫");
    await act(async () => { await vi.advanceTimersByTimeAsync(30); });
    const brief = panel().getByRole("button", {name:/Weekend café/});
    fireEvent.click(brief);
    expect(brief).toHaveAttribute("aria-expanded", "true");
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(brief).toHaveAttribute("aria-expanded", "true");
    const search = panel().getByRole("searchbox", {name:"搜尋已存簡報"});
    fireEvent.change(search, {target:{value:"  "}});
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(panel().getByText("Keep open")).toBeVisible();
    fireEvent.change(search, {target:{value:"Weekend"}});
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(brief).toHaveAttribute("aria-expanded", "false");
  } finally {
    vi.useRealTimers();
  }
});

it("writes a saved brief into the new-chat handoff from the library", async () => {
  const review = createReviewClient();
  const { result: thread } = await review.request<{ result: StudioThread }>("/studio/commands", { method: "POST", body: JSON.stringify({ action: "create_thread", payload: { title: "Reusable", topic: "creation" } }) });
  await review.reply({ conversation_id: thread.conversation_id, locale: "zh-HK", message: "你好" });
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "save_brief", payload: { threadId: thread.id, revision: 0, sections: [{ id: "a", text: "第一個段落", sourceIds: [] }] } }) });
  mount(review, thread.id);
  await screen.findByRole("heading", { name: "Reusable" });
  open("作品庫");
  const entry = await panel().findByRole("button", { name: /Reusable/ });
  fireEvent.click(entry);
  const reuse = await panel().findByRole("link", { name: "以此簡報開始新對話" });
  fireEvent.click(reuse);
  const stored = sessionStorage.getItem("studio.reuseBrief") ?? "";
  expect(stored).toContain("重用這份簡報");
  expect(stored).toContain("第一個段落");
});
it("adds a saved brief to the current chat draft without leaving the conversation", async () => {
  const review = createReviewClient();
  const { result: thread } = await review.request<{ result: StudioThread }>("/studio/commands", { method: "POST", body: JSON.stringify({ action: "create_thread", payload: { title: "Reusable", topic: "creation" } }) });
  await review.reply({ conversation_id: thread.conversation_id, locale: "zh-HK", message: "你好" });
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "save_brief", payload: { threadId: thread.id, revision: 0, sections: [{ id: "a", text: "第一個段落", sourceIds: [] }] } }) });
  mount(review, thread.id);
  await screen.findByRole("heading", { name: "Reusable" });
  const composer = screen.getByRole("textbox", { name: "繼續討論" });
  fireEvent.change(composer, { target: { value: "保留目前的草稿" } });
  open("作品庫");
  fireEvent.click(await panel().findByRole("button", { name: /Reusable/ }));
  fireEvent.click(await panel().findByRole("button", { name: "加入目前對話草稿" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect((composer as HTMLTextAreaElement).value).toContain("保留目前的草稿");
  expect((composer as HTMLTextAreaElement).value).toContain("重用這份簡報");
  expect((composer as HTMLTextAreaElement).value).toContain("第一個段落");
  expect(sessionStorage.getItem("studio.reuseBrief")).toBeNull();
  await waitFor(() => expect(composer).toHaveFocus());
});

it("keeps private-source sections out of the new-chat handoff", async () => {
  const review = createReviewClient();
  const { result: thread } = await review.request<{ result: StudioThread }>("/studio/commands", { method: "POST", body: JSON.stringify({ action: "create_thread", payload: { title: "Private reuse", topic: "creation" } }) });
  await review.reply({ conversation_id: thread.conversation_id, locale: "zh-HK", message: "你好" });
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "add_source", payload: {
    threadId: thread.id, revision: 0, title: "Private note", content: "Private observation", question: "Q",
    platform: "manual", observed_at: "2026-12-14T00:00:00Z", kind: "private", shareable: false,
    region: "HK", language: "zh-Hant",
  } }) });
  const detail = await review.request<StudioDetail>("/studio/threads/" + thread.id);
  const sourceId = detail.sources[0].id;
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "save_brief", payload: {
    threadId: thread.id, revision: 1,
    sections: [{ id: "a", text: "Private observation", sourceIds: [sourceId] }, { id: "b", text: "Creator idea", sourceIds: [] }],
  } }) });
  mount(review, thread.id);
  await screen.findByRole("heading", { name: "Private reuse" });
  open("作品庫");
  const entry = await panel().findByRole("button", { name: /Private reuse/ });
  fireEvent.click(entry);
  fireEvent.click(await panel().findByRole("link", { name: "以此簡報開始新對話" }));
  const stored = sessionStorage.getItem("studio.reuseBrief") ?? "";
  expect(stored).toContain("公開段落");
  expect(stored).toContain("Creator idea");
  expect(stored).not.toContain("Private observation");
});
it("keeps private-source sections out when adding a saved brief to the current chat", async () => {
  const review = createReviewClient();
  const { result: thread } = await review.request<{ result: StudioThread }>("/studio/commands", { method: "POST", body: JSON.stringify({ action: "create_thread", payload: { title: "Private reuse", topic: "creation" } }) });
  await review.reply({ conversation_id: thread.conversation_id, locale: "zh-HK", message: "你好" });
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "add_source", payload: {
    threadId: thread.id, revision: 0, title: "Private note", content: "Private observation", question: "Q",
    platform: "manual", observed_at: "2026-12-14T00:00:00Z", kind: "private", shareable: false,
    region: "HK", language: "zh-Hant",
  } }) });
  const detail = await review.request<StudioDetail>("/studio/threads/" + thread.id);
  const sourceId = detail.sources[0].id;
  await review.request("/studio/commands", { method: "POST", body: JSON.stringify({ action: "save_brief", payload: {
    threadId: thread.id, revision: 1,
    sections: [{ id: "a", text: "Private observation", sourceIds: [sourceId] }, { id: "b", text: "Creator idea", sourceIds: [] }],
  } }) });
  mount(review, thread.id);
  await screen.findByRole("heading", { name: "Private reuse" });
  open("作品庫");
  fireEvent.click(await panel().findByRole("button", { name: /Private reuse/ }));
  fireEvent.click(await panel().findByRole("button", { name: "加入目前對話草稿" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const composer = screen.getByRole("textbox", { name: "繼續討論" }) as HTMLTextAreaElement;
  expect(composer.value).toContain("公開段落");
  expect(composer.value).toContain("Creator idea");
  expect(composer.value).not.toContain("Private observation");
  expect(sessionStorage.getItem("studio.reuseBrief")).toBeNull();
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
  it("searches saved briefs through the active brand and keeps the query field available through refetches",async()=>{
    const client=createReviewClient();
    const post=(action:string,payload:object)=>({method:"POST",body:JSON.stringify({action,payload})});
    for(const title of ["Weekend café","Tea notes"]) {
      const {result}=await client.request<{result:StudioThread}>("/studio/commands",post("create_thread",{title,topic:"creation",initialPrompt:""}));
      await client.request("/studio/commands",post("save_brief",{threadId:result.id,revision:0,sections:[{id:"a",sourceIds:[],text:title+" draft"}]}));
    }
    mount(client);
    await screen.findByRole("textbox",{name:"想問甚麼？"});
    open("作品庫");
    const search=await panel().findByRole("searchbox",{name:"搜尋已存簡報"});
    expect(panel().getByRole("button",{name:/Weekend café/})).toBeVisible();
    fireEvent.change(search,{target:{value:"Tea"}});
    await waitFor(()=>expect(panel().queryByRole("button",{name:/Weekend café/})).toBeNull(),{timeout:1500});
    expect(panel().getByRole("button",{name:/Tea notes/})).toBeVisible();
    expect(search).toHaveValue("Tea");
    fireEvent.change(search,{target:{value:"missing"}});
    expect(await panel().findByText("沒有符合的已存簡報")).toBeVisible();
    expect(search).toHaveValue("missing");
    fireEvent.change(search,{target:{value:""}});
    await waitFor(()=>expect(panel().getByRole("button",{name:/Weekend café/})).toBeVisible(),{timeout:1500});
    expect(panel().getByRole("button",{name:/Tea notes/})).toBeVisible();
  });

  it("opens tools from the composer and undoes an insertion without losing a selected reply",async()=>{
    const client=createReviewClient();
    const {result}=await client.request<{result:StudioThread}>("/studio/commands",{method:"POST",body:JSON.stringify({
      action:"create_thread",payload:{title:"咖啡店開張",topic:"creation",initialPrompt:""},
    })});
    await client.reply({conversation_id:result.conversation_id,message:"咖啡店開張",locale:"zh-HK"});
    const send=vi.spyOn(client,"reply");
    mount(client,result.id);
    const draft=await screen.findByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"週末開幕"}});
    const angle=screen.getByRole("button",{name:/B 介紹主理人/});
    fireEvent.click(angle);
    const before=(draft as HTMLTextAreaElement).value;
    const tools=screen.getByRole("button",{name:"在對話中加入工具"});
    expect(tools).toHaveAttribute("aria-haspopup","dialog");
    fireEvent.click(tools);
    fireEvent.click(panel().getByRole("button",{name:"寫下一篇文案"}));
    expect(draft).toHaveValue(before+"\n幫我把描述整理成一篇貼文，保留我的語氣。");
    fireEvent.click(screen.getByRole("button",{name:"復原加入"}));
    expect(draft).toHaveValue(before);
    expect(screen.queryByRole("button",{name:"復原加入"})).toBeNull();
    expect(draft).toHaveFocus();
    expect(angle).toHaveAttribute("aria-pressed","true");
    expect(h.navigate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("only opens the tools shortcut deliberately, and stops offering undo once edited",async()=>{
    const client=createReviewClient();
    const {result}=await client.request<{result:StudioThread}>("/studio/commands",{method:"POST",body:JSON.stringify({
      action:"create_thread",payload:{title:"My chat",topic:"creation",initialPrompt:""},
    })});
    const send=vi.spyOn(client,"reply");
    mount(client,result.id);
    const draft=await screen.findByRole("textbox",{name:"繼續討論"});
    fireEvent.keyDown(draft,{key:"/"});
    fireEvent.keyDown(draft,{key:"/",ctrlKey:true,isComposing:true});
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(draft,{key:"/",metaKey:true});
    expect(panel().getByRole("heading",{name:"創作工具"})).toBeVisible();
    close();
    expect(draft).toHaveValue("");
    fireEvent.keyDown(draft,{key:"/",ctrlKey:true});
    fireEvent.click(panel().getByRole("button",{name:"寫下一篇文案"}));
    expect(screen.getByRole("button",{name:"復原加入"})).toBeVisible();
    fireEvent.change(draft,{target:{value:"改為英文"}});
    expect(screen.queryByRole("button",{name:"復原加入"})).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("keeps a new chat's original note, numbered starters and mission when a combined insertion is undone",async()=>{
    const client=createReviewClient();
    mount(client);
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    const mission=screen.getByRole("combobox",{name:"任務（可選）"});
    await within(mission).findByRole("option",{name:/Café visit/});
    fireEvent.change(mission,{target:{value:"cafe"}});
    fireEvent.change(draft,{target:{value:"週末開幕"}});
    const starter=screen.getByRole("button",{name:/想貼文點子/});
    fireEvent.click(starter);
    const initial=(draft as HTMLTextAreaElement).value;
    fireEvent.click(screen.getByRole("button",{name:"在對話中加入工具"}));
    fireEvent.click(panel().getByRole("button",{name:"多選"}));
    fireEvent.click(panel().getByRole("button",{name:"寫下一篇文案"}));
    fireEvent.click(panel().getByRole("button",{name:"提交前檢查一次"}));
    fireEvent.click(panel().getByRole("button",{name:"加入草稿 (2)"}));
    expect((draft as HTMLTextAreaElement).value).toBe(initial+"\n幫我把描述整理成一篇貼文，保留我的語氣。\n對照任務要求，幫我找出作品還欠甚麼。");
    fireEvent.click(screen.getByRole("button",{name:"還原"}));
    expect(draft).toHaveValue(initial);
    expect(starter).toHaveAttribute("aria-pressed","true");
    expect(mission).toHaveValue("cafe");
    fireEvent.click(screen.getByRole("button",{name:"還原"}));
    expect(draft).toHaveValue("週末開幕");
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("keeps a later mission choice when undoing a tool and clears undo after typing",async()=>{
    mount(createReviewClient());
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    fireEvent.change(draft,{target:{value:"第一版"}});
    fireEvent.keyDown(draft,{key:"/",ctrlKey:true});
    fireEvent.click(panel().getByRole("button",{name:"寫下一篇文案"}));
    const mission=screen.getByRole("combobox",{name:"任務（可選）"});
    await within(mission).findByRole("option",{name:/Café visit/});
    fireEvent.change(mission,{target:{value:"cafe"}});
    fireEvent.click(screen.getByRole("button",{name:"還原"}));
    expect(mission).toHaveValue("cafe");
    expect(draft).toHaveValue("第一版");
    fireEvent.click(screen.getByRole("button",{name:"在對話中加入工具"}));
    fireEvent.click(panel().getByRole("button",{name:"提交前檢查一次"}));
    fireEvent.change(draft,{target:{value:"我的修改"}});
    expect(screen.queryByRole("button",{name:"還原"})).toBeNull();
    expect(draft).toHaveValue("我的修改");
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

describe("Combining creative tools", () => {
  const tool = (name: string | RegExp) => panel().getByRole("button", {name});
  const search = (value: string) => fireEvent.change(panel().getByRole("searchbox"), {target:{value}});

  it("distinguishes the two English review actions and inserts only after confirmation",async()=>{
    h.lang="en";
    const client=createReviewClient();
    const send=vi.spyOn(client,"reply");
    mount(client);
    const draft=await screen.findByRole("textbox",{name:"What would you like to ask?"});
    const openTools=()=>fireEvent.click(within(screen.getByRole("navigation",{name:"Creator tools"}))
      .getByRole("button",{name:"Creative tools"}));
    openTools();
    expect(tool("Review a post")).toBeVisible();
    expect(tool("Review post metrics")).toBeVisible();
    fireEvent.click(tool("Combine"));
    search("文案");
    fireEvent.click(tool("Write the caption"));
    search("brief");
    fireEvent.click(tool("Turn an idea into a brief"));
    expect(draft).toHaveValue("");
    fireEvent.click(tool("Add to draft (2)"));
    expect((draft as HTMLTextAreaElement).value).toMatch(/^Turn my description into a caption.*\n.*script/);
    openTools();
    fireEvent.click(tool("Review post metrics"));
    expect((draft as HTMLTextAreaElement).value).toContain("Ask what metrics I have first.");
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the chosen order across bilingual searches and inserts once in the same thread", async () => {
    const client = createReviewClient();
    const {result}=await client.request<{result:StudioThread}>("/studio/commands",{method:"POST",body:JSON.stringify({
      action:"create_thread",payload:{title:"Weekend",topic:"creation",initialPrompt:""},
    })});
    const send=vi.spyOn(client,"reply");
    mount(client,result.id);
    const draft=await screen.findByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"週末咖啡店"}});
    open("創作工具");
    fireEvent.click(tool("多選"));
    expect(tool(/加入草稿/)).toBeDisabled();
    search(" CAPTION ");
    fireEvent.click(tool("寫下一篇文案"));
    search("拍攝");
    fireEvent.click(tool("把靈感變成拍攝簡報"));
    search("沒有這個工具");
    expect(panel().getByRole("status")).toHaveTextContent("沒有符合的工具");
    expect(draft).toHaveValue("週末咖啡店");
    fireEvent.click(tool(/加入草稿.*2/));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((draft as HTMLTextAreaElement).value).toMatch(/^週末咖啡店\n幫我把描述.*\n幫我整理/);
    expect(send).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("removes individual selections, starts fresh after closing and preserves the mission", async () => {
    const client=createReviewClient();
    mount(client);
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    const mission=screen.getByRole("combobox",{name:"任務（可選）"});
    await within(mission).findByRole("option",{name:/Café visit/});
    fireEvent.change(mission,{target:{value:"cafe"}});
    expect(mission).toHaveValue("cafe");
    fireEvent.change(draft,{target:{value:"保留我的草稿"}});
    open("創作工具");
    fireEvent.click(tool("多選"));
    fireEvent.click(tool("寫下一篇文案"));
    fireEvent.click(tool("提交前檢查一次"));
    fireEvent.click(tool("移除寫下一篇文案"));
    expect(tool("寫下一篇文案")).toHaveAttribute("aria-pressed","false");
    expect(tool("提交前檢查一次")).toHaveAttribute("aria-pressed","true");
    close();
    expect(draft).toHaveValue("保留我的草稿");
    open("創作工具");
    expect(tool("多選")).toHaveAttribute("aria-pressed","false");
    fireEvent.click(tool("寫下一篇文案"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(draft).toHaveValue("保留我的草稿\n幫我把描述整理成一篇貼文，保留我的語氣。");
    expect(mission).toHaveValue("cafe");
  });

  it("keeps all selections on an overlength draft until the creator removes one and retries", async () => {
    mount(createReviewClient());
    const draft=await screen.findByRole("textbox",{name:"想問甚麼？"});
    const original="字".repeat(3973);
    fireEvent.change(draft,{target:{value:original}});
    open("創作工具");
    fireEvent.click(tool("多選"));
    fireEvent.click(tool("寫下一篇文案"));
    fireEvent.click(tool("提交前檢查一次"));
    fireEvent.click(tool(/加入草稿.*2/));
    expect(panel().getByRole("alert")).toBeVisible();
    expect(draft).toHaveValue(original);
    expect(tool("寫下一篇文案")).toHaveAttribute("aria-pressed","true");
    fireEvent.click(tool("提交前檢查一次"));
    expect(panel().queryByRole("alert")).toBeNull();
    fireEvent.click(tool(/加入草稿.*1/));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(draft).toHaveValue(original+"\n幫我把描述整理成一篇貼文，保留我的語氣。");
  });

  it("keeps image handling separate and supports clearing a filtered selection",async()=>{
    mount(createReviewClient());
    await screen.findByRole("textbox",{name:"想問甚麼？"});
    open("創作工具");
    expect(tool("看懂圖片問題")).toBeVisible();
    fireEvent.click(tool("多選"));
    expect(panel().queryByRole("button",{name:"看懂圖片問題"})).toBeNull();
    fireEvent.click(tool("寫下一篇文案"));
    search("成長");
    fireEvent.click(tool("清除選擇"));
    expect(tool(/加入草稿/)).toBeDisabled();
    search("");
    expect(tool("寫下一篇文案")).toHaveAttribute("aria-pressed","false");
    fireEvent.click(tool("多選"));
    expect(tool("看懂圖片問題")).toBeVisible();
  });
});

it("opens the chosen reply as a private draft, keeps the note and respects a cancelled replacement",async()=>{
  const client=createReviewClient();
  const {result}=await client.request<{result:StudioThread}>("/studio/commands",{method:"POST",body:JSON.stringify({
    action:"create_thread",payload:{title:"咖啡店",topic:"creation",initialPrompt:""},
  })});
  const send=(message:string)=>client.reply({conversation_id:result.conversation_id,message,locale:"zh-HK"});
  await send("咖啡店");
  const original=await send("幫我寫文案");
  const revised=await send("請調整上一則回覆，精簡內容。");
  const reply=vi.spyOn(client,"reply");
  const requests=vi.spyOn(client,"request");
  mount(client,result.id);
  const note=await screen.findByRole("textbox",{name:"繼續討論"});
  fireEvent.change(note,{target:{value:"下一則訊息"}});
  fireEvent.click(screen.getByRole("button",{name:"比較版本"}));
  fireEvent.click(panel().getByRole("button",{name:"用原版編輯簡報"}));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("heading",{name:"你的拍攝簡報"})).toHaveFocus();
  const field=screen.getByRole("textbox",{name:"段落 1"});
  expect(field).toHaveValue(original.answer);
  expect(note).toHaveValue("下一則訊息");
  fireEvent.change(field,{target:{value:"未保存的修改"}});
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  const choice=()=>within(screen.getByRole("dialog",{name:"如何使用這則回覆？"}));
  fireEvent.click(screen.getByRole("button",{name:"比較版本"}));
  fireEvent.click(panel().getByRole("button",{name:"用最新版編輯簡報"}));
  fireEvent.click(choice().getByRole("button",{name:"取消"}));
  expect(screen.getByRole("dialog",{name:"比較回覆"})).toBeVisible();
  fireEvent.click(panel().getByRole("button",{name:"關閉"}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("未保存的修改");
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  fireEvent.click(screen.getByRole("button",{name:"比較版本"}));
  fireEvent.click(panel().getByRole("button",{name:"用最新版編輯簡報"}));
  fireEvent.click(choice().getByRole("button",{name:"取代未保存的草稿"}));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue(revised.answer);
  expect(note).toHaveValue("下一則訊息");
  expect(reply).not.toHaveBeenCalled();
  expect(h.navigate).not.toHaveBeenCalled();
  expect(requests.mock.calls.some(([,options])=>options?.method==="POST")).toBe(false);
});
