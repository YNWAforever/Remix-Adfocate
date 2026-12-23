import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StudioDetail } from "@/lib/studio/types";
import { defaultBrand as approvedBrand, parseBrandProfile, type StudioBrand } from "@/lib/studio/brand";
import { ApiError } from "@/lib/api";
import * as api from "@/lib/api";
import { briefDraftKey, composerDraftKey, readCachedBriefDraft, readComposerDraft, writeBriefDraft } from "@/lib/studio/draftCache";
import { readLastWork, rememberLastWork, type StudioDraftScope } from "@/lib/studio/lastWork";
import { chatNotesKey, readChatNotes } from "@/lib/studio/chatNotes";
import { StudioReview } from "@/lib/studio/review";
import { createReviewClient } from "@/studio-review/sample";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { suggestGrowthExperiments } from "@/lib/studio/growthExperiment";
vi.mock("../integrations/IntegrationSourcePanel",()=>({IntegrationSourcePanel:({onLoginRequired}:{onLoginRequired?:()=>void})=><button onClick={onLoginRequired}>Simulate source session loss</button>}));
const h=vi.hoisted(()=>({historyError:null as Error|null,history:[] as {id:string;title:string}[],nextPage:null as number|null,threadArgs:[] as unknown[][],error:null as Error|null,refetch:vi.fn(),detail:null as StudioDetail|null,blocker:null as {shouldBlockFn:()=>boolean;enableBeforeUnload?:boolean}|null,mutate:vi.fn(),chat:vi.fn(),pending:false,invalidate:vi.fn(),title:vi.fn(),titlePending:false,growth:{data:undefined as unknown,isError:false,isPending:false,isFetching:false,refetch:vi.fn()}}));
vi.mock("@tanstack/react-router",()=>({useBlocker:(options:{shouldBlockFn:()=>boolean})=>{h.blocker=options;},useNavigate:()=>vi.fn(),Link:({children,to,search}:{children:React.ReactNode;to:string;search?:{c?:string;resume?:string}})=><a href={to+(search?.c?"?c="+search.c+(search.resume?"&resume="+search.resume:""):"")}>{children}</a>}));
vi.mock("@/lib/assistantStream",()=>({assistantChatWithFallback:(body:unknown)=>h.chat(body)}));
vi.mock("@/lib/i18n",()=>({useI18n:()=>({lang:"zh",t:(key:string)=>key})}));
vi.mock("@/lib/queries/kocmax",()=>({useBalance:()=>({data:{balance:120}}),useUnreadCount:()=>({data:0}),useAssistantChat:()=>({isPending:h.pending,mutateAsync:h.chat}),useMe:()=>({data:{id:"creator-a"}}),useMissions:()=>({data:[]}),useMyMissions:()=>({data:[{id:"submission",creator_workflow_mode:"active_workspace",missions:{title:"Tea"}}]})}));
vi.mock("@/lib/studio/queries",()=>({studioKeys:{detail:(id:string)=>[id]},useStudioGrowthOverview:()=>h.growth,useStudioThreads:(...args:unknown[])=>{h.threadArgs.push(args);return {data:{threads:h.history.filter(row=>!args[4]||row.title.includes(String(args[4]))),nextPage:h.nextPage},error:h.historyError,isError:!!h.historyError};},useStudioThread:()=>({data:h.detail,isError:!!h.error,error:h.error,refetch:h.refetch}),useStudioCommand:()=>({mutateAsync:h.mutate,isPending:false}),useRefreshThreadTitle:()=>({mutateAsync:h.title,isPending:h.titlePending})}));
const brandSupport=vi.hoisted(()=>({ available: true, brands: [] as StudioBrand[] }));
vi.mock("@tanstack/react-query",()=>({useQueryClient:()=>({invalidateQueries:h.invalidate,setQueryData:vi.fn()}),useQuery:({queryKey}:{queryKey:string[]})=>
  queryKey[1] === "brands" ? {data:{available:brandSupport.available,brands:brandSupport.brands}} :
  {data:{workflow:{state:"drafting"},pendingReward:null,workItems:[{id:"item",title:"Reel",state:"drafting",draft:{revision:2}}]}}}));
import { StudioWorkspace } from "./StudioWorkspace";
it("copies saved private content without writes, clears targets and focuses the editor",()=>{
  prepare();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  expect(screen.getByText("由 v1 複製 · 未保存 · 私人")).toBeVisible();
  expect(screen.getByRole("heading",{name:"你的拍攝簡報"})).toHaveFocus();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Private observation");
  expect(screen.getByRole("textbox",{name:"段落 1"}).id).not.toBe("brief-private-section");
  expect(screen.getByRole("combobox",{name:"選擇已接任務"})).toHaveValue("");
  expect(screen.getByRole("button",{name:"保存私人簡報"})).toBeEnabled();
  expect(h.mutate).not.toHaveBeenCalled();
});
it("keeps unsaved edits on cancel and returns focus to the initiating card",()=>{
  prepare();fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Keep this"}});
  const button=screen.getByRole("button",{name:"複製簡報 v1 成新草稿"});fireEvent.click(button);
  fireEvent.click(screen.getByRole("button",{name:"保留目前草稿"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Keep this");expect(button).toHaveFocus();
});
it.each(["revoked","removed"])("revalidates %s while replacement is open",kind=>{
  const view=prepare();fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Keep this"}});
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  if(kind==="revoked")h.detail!.sources[0].revoked_at="2026-11-05";else h.detail!.briefs=[];
  view.rerender(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:"以此版本建立草稿"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Keep this");
  expect(document.body).toHaveTextContent("版本或來源已改變");expect(h.mutate).not.toHaveBeenCalled();
});
it("retains unknown save request and blocks copying until the same request resolves",async()=>{
  h.mutate.mockRejectedValue(new Error("offline"));prepare();
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Edit"}});
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(document.body).toHaveTextContent("未能保存"));
  expect(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledTimes(2));
  expect(h.mutate.mock.calls[1][0].requestId).toBe(h.mutate.mock.calls[0][0].requestId);
});
it.each([false,true])("marks exactly saved copy saved without clobbering later edits (edit=%s)",async edit=>{
  let resolve!:(v:unknown)=>void;h.mutate.mockImplementation(()=>new Promise(r=>{resolve=r;}));prepare();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  expect(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"})).toBeDisabled();
  const saved=h.mutate.mock.calls[0][0].payload.sections;
  if(edit)fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Later edit"}});
  resolve({result:{...h.detail!.briefs[0],id:"new",version:2,sections:saved}});
  await waitFor(()=>expect(document.body).toHaveTextContent("私人簡報已保存"));
  expect(screen.getByText(edit?"由 v1 複製 · 未保存 · 私人":"由 v1 複製 · 已保存 · 私人")).toBeVisible();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue(edit?"Later edit":"Private observation");
});
it("handles detail refetch before save resolution and never steals typing focus",async()=>{
  let resolve!:(v:unknown)=>void;h.mutate.mockImplementation(()=>new Promise(r=>{resolve=r;}));const view=prepare();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  const saved={...h.detail!.briefs[0],id:"saved",version:2,sections:h.mutate.mock.calls[0][0].payload.sections};
  h.detail={...h.detail!,thread:{...h.detail!.thread,revision:3},briefs:[saved,...h.detail!.briefs]};
  view.rerender(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"段落 1"});input.focus();fireEvent.change(input,{target:{value:"Newer local edit"}});
  resolve({result:saved});await waitFor(()=>expect(document.body).toHaveTextContent("私人簡報已保存"));
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(input).toHaveValue("Newer local edit");expect(input).toHaveFocus();
  expect(screen.getByText("由 v1 複製 · 未保存 · 私人")).toBeVisible();
});
it("failed copied save retains origin and sections; 401 removes the replacement chooser",async()=>{
  h.mutate.mockRejectedValue(new ApiError(409,"stale","stale"));const view=prepare();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(document.body).toHaveTextContent("未能保存"));
  expect(screen.getByText("由 v1 複製 · 未保存 · 私人")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  expect(screen.getByRole("button",{name:"保留目前草稿"})).toBeVisible();
  h.error=new ApiError(401,"no_auth","no_auth");view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"保留目前草稿"})).not.toBeInTheDocument();
  expect(screen.queryByText("Private observation")).not.toBeInTheDocument();
});
beforeEach(()=>{
  vi.restoreAllMocks();
  sessionStorage.clear();
  brandSupport.available=true;
  brandSupport.brands=[];
  h.blocker=null;
  h.error=null;h.refetch.mockReset();
  h.historyError=null;h.history=[];h.nextPage=null;h.threadArgs=[];
  h.growth={data:undefined,isError:false,isPending:false,isFetching:false,refetch:vi.fn()};
  h.chat.mockReset();
  h.pending=false;h.mutate.mockReset();h.title.mockReset();h.titlePending=false;h.detail={thread:{id:"thread",title:"Tea brief",topic:"creation",mission_id:null,conversation_id:"conversation",revision:2,created_at:"2026-10-31"},sources:[{id:"private",thread_id:"thread",title:"Private note",content:"Private observation",kind:"private",shareable:false,question:"Question",platform:"manual",region:"HK",language:"zh-Hant",observed_at:"2026-10-31T00:00:00Z",url:null,revoked_at:null,status:"unverified"}],briefs:[{id:"brief",thread_id:"thread",version:1,created_at:"2026-10-31",sections:[{id:"private-section",text:"Private observation",sourceIds:["private"]},{id:"own",text:"My own idea",sourceIds:[]}]}],shares:[],messages:[]};
});
it("keeps a failed preference suggestion and retires only its original turn after saving and reopening",async()=>{
  h.detail={...h.detail!,messages:[
    {id:crypto.randomUUID(),role:"user",content:"記住：我喜歡廣東話。",created_at:"2026-11-09"},
    {id:"m2",role:"assistant",content:"這是文案草稿。",created_at:"2026-11-09"},
  ]};
  const apiFetch=vi.spyOn(api,"apiFetch").mockRejectedValueOnce(new ApiError(503,"busy","retry"))
    .mockResolvedValueOnce({id:null,revision:1,profile:{memories:["用簡短廣東話"]}});
  const restoreDialog = mockStudioDialog();
  try {
    const view=render(<StudioWorkspace threadId="thread"/>);
    const suggestion=() => screen.queryByRole("button",{name:"記住這個偏好"});
    fireEvent.click(suggestion()!);
    const field=screen.getByRole("textbox",{name:"偏好 1"});
    expect(field).toHaveValue("我喜歡廣東話");
    fireEvent.change(field,{target:{value:"用簡短廣東話"}});
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"儲存"}));
    await screen.findByText("未能儲存，請再試一次。");
    expect(field).toHaveValue("用簡短廣東話");
    expect(suggestion()).not.toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"儲存"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    const submitted = JSON.parse(String(apiFetch.mock.calls[1][1]?.body)).profile;
    expect(submitted.memories).toEqual(["用簡短廣東話"]);
    expect(suggestion()).toBeNull();
    view.rerender(<StudioWorkspace/>);
    view.rerender(<StudioWorkspace threadId="thread"/>);
    expect(suggestion()).toBeNull();
    expect(screen.getByText("記住：我喜歡廣東話。")).toBeVisible();

    // A fresh browser starts with the saved profile and an empty set of local decisions.
    const saved = parseBrandProfile(submitted);
    expect(saved).not.toBeNull();
    brandSupport.brands = [{ id: null, revision: 1, profile: saved! }];
    view.unmount();
    const reopened = render(<StudioWorkspace threadId="thread"/>);
    expect(screen.getByText("記住：我喜歡廣東話。")).toBeVisible();
    expect(suggestion()).toBeNull();
    const composer = screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(composer,{target:{value:"還未完成"}});
    fireEvent.click(screen.getByRole("button",{name:"品牌記憶 · 1"}));
    expect(screen.getByRole("textbox",{name:"偏好 1"})).toHaveValue("用簡短廣東話");
    fireEvent.click(screen.getByRole("button",{name:"取消"}));
    expect(composer).toHaveValue("還未完成");
    expect(apiFetch).toHaveBeenCalledTimes(2);

    // The same words in a later message can still prompt a fresh decision.
    h.detail!.messages[0] = { ...h.detail!.messages[0], id: crypto.randomUUID() };
    reopened.rerender(<StudioWorkspace threadId="thread"/>);
    expect(suggestion()).toBeVisible();
  } finally {
    restoreDialog();
  }
});
it("keeps the current chat usable without offering unavailable brand writes",()=>{
  brandSupport.available=false;
  h.detail={...h.detail!,messages:[
    {id:"m1",role:"user",content:"我喜歡用廣東話。",created_at:"2026-11-09"},
    {id:"m2",role:"assistant",content:"想從哪個角度開始？\nA. 日常\nB. 故事",created_at:"2026-11-09"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("combobox",{name:"目前品牌"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:/品牌記憶/})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"記住這個偏好"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"設定 · 我的品牌"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/B 故事/}));
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toHaveValue("故事");
  expect(screen.getByRole("button",{name:"送出"})).toBeEnabled();
  expect(h.chat).not.toHaveBeenCalled();
});
it("auto-sends the home prompt once when opening a new thread",async()=>{
  h.detail={...h.detail!,thread:{...h.detail!.thread,initial_prompt:"幫我看這個任務"},messages:[]} as StudioDetail;
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-auto",conversation_id:"conversation",answer:"好的"});
  render(<StudioWorkspace threadId="thread" autoSend/>);
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(1));
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:"幫我看這個任務"});
});
it("offers to continue the same topic after a saved partial answer",async()=>{
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-soft",conversation_id:"conversation",answer:"已整理到一部分",limitations:["soft_deadline"]});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我查 skincare"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const button=await screen.findByRole("button",{name:"繼續查詢"});
  fireEvent.click(button);
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(2));
  expect(h.chat.mock.calls[1][0]).toMatchObject({message:"幫我查 skincare"});
  expect(h.chat.mock.calls[1][0].client_request_id).not.toBe(h.chat.mock.calls[0][0].client_request_id);
});
it("names the assistant error code instead of blaming a slow skill lookup",async()=>{
  h.chat.mockRejectedValueOnce(new ApiError(503,"LOCAL_FIXTURE_NOT_IMPLEMENTED","missing"));
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我看這個任務"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const status=await screen.findByText(/暫時未能回覆（LOCAL_FIXTURE_NOT_IMPLEMENTED）/);
  expect(status).toBeVisible();
  expect(document.body).not.toHaveTextContent("資料技能查詢較慢");
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toHaveValue("幫我看這個任務");
});
it("retries a terminal unknown turn with a fresh request id",async()=>{
  h.chat.mockRejectedValueOnce(new ApiError(503,"provider_outcome_unknown","unknown"));
  h.chat.mockResolvedValueOnce({persistence:"saved",request_id:"req-retry",conversation_id:"conversation",answer:"重試後的回覆"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"幫我查 slow skill"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const log=await screen.findByRole("region",{name:"對話紀錄"});
  expect(await within(log).findByText("今次未能完成。文字已保留，重試會建立新要求。")).toBeVisible();
  expect(within(log).getByRole("button",{name:"編輯草稿"})).toBeVisible();
  expect(input).toHaveValue("幫我查 slow skill");
  fireEvent.click(within(log).getByRole("button",{name:"編輯草稿"}));
  expect(input).toHaveFocus();
  fireEvent.click(within(log).getByRole("button",{name:"重試"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(2));
  expect(h.chat.mock.calls[1][0]).toMatchObject({message:"幫我查 slow skill"});
  expect(h.chat.mock.calls[1][0].client_request_id).not.toBe(h.chat.mock.calls[0][0].client_request_id);
});
it("retries a transient reply failure with the same request and keeps the draft",async()=>{
  h.chat.mockRejectedValueOnce(new ApiError(503,"busy","retry"));
  h.chat.mockResolvedValueOnce({persistence:"saved",request_id:"req-retry",conversation_id:"conversation",answer:"重試後的回覆"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"保留這段草稿"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const log=await screen.findByRole("region",{name:"對話紀錄"});
  expect(await within(log).findByText(/暫時未能回覆（busy）/)).toBeVisible();
  expect(input).toHaveValue("保留這段草稿");
  fireEvent.click(within(log).getByRole("button",{name:"重試"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(2));
  expect(h.chat.mock.calls[1][0].client_request_id).toBe(h.chat.mock.calls[0][0].client_request_id);
});
it("offers a retry inside the thread when a reply does not start and clears it on edit",async()=>{
  h.chat.mockResolvedValueOnce({code:"MODEL_UNAVAILABLE",error:"unavailable"});
  h.chat.mockResolvedValueOnce({persistence:"saved",request_id:"req-retry",conversation_id:"conversation",answer:"重試後的回覆"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"幫我準備短片"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const log=await screen.findByRole("region",{name:"對話紀錄"});
  expect(await within(log).findByText("未能開始回覆。文字已保留，請再試一次。")).toBeVisible();
  fireEvent.change(input,{target:{value:"新的方向"}});
  expect(within(log).queryByRole("button",{name:"重試"})).not.toBeInTheDocument();
  fireEvent.change(input,{target:{value:"幫我準備短片"}});
  expect(within(log).queryByRole("button",{name:"重試"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(2));
  expect(h.chat.mock.calls[1][0].client_request_id).not.toBe(h.chat.mock.calls[0][0].client_request_id);
});
it("offers a fresh retry after a pending result becomes unknown",async()=>{
  vi.spyOn(api,"apiFetch").mockResolvedValue({state:"unknown",request_id:"req-check"} as never);
  h.chat.mockResolvedValue({persistence:"unknown",request_id:"req-check"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"幫我查未完成事項"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  fireEvent.click(await screen.findByRole("button",{name:"查看結果"}));
  const log=await screen.findByRole("region",{name:"對話紀錄"});
  expect(await within(log).findByText("今次未能完成。文字已保留，重試會建立新要求。")).toBeVisible();
  expect(input).toHaveValue("幫我查未完成事項");
  expect(within(log).getByRole("button",{name:"重試"})).toBeVisible();
});
it("keeps waiting while a checked request is still generating",async()=>{
  vi.spyOn(api,"apiFetch").mockResolvedValue({state:"generating",persistence:"unknown",request_id:"req-check"} as never);
  h.chat.mockResolvedValue({persistence:"unknown",request_id:"req-check"});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我查未完成事項"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  fireEvent.click(await screen.findByRole("button",{name:"查看結果"}));
  await waitFor(()=>expect(document.body).toHaveTextContent("要求仍在處理，請稍後再查看。"));
  expect(screen.getByRole("button",{name:"查看結果"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"重試"})).not.toBeInTheDocument();
});
it("recovers a streamed error before reservation without checking an undefined identifier",async()=>{
  h.chat.mockResolvedValueOnce({code:"RATE_LIMITED",error:"wait"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"Give me options"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  expect(await screen.findByText("請稍候再送出。文字已保留。")).toBeVisible();
  expect(input).toHaveValue("Give me options");
  expect(screen.queryByRole("button",{name:"查看結果"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"重試"})).not.toBeInTheDocument();
});
it("offers a single explicit retry for a terminal stream outcome",async()=>{
  h.chat.mockResolvedValueOnce({code:"provider_outcome_unknown",persistence:"unknown",request_id:"req-ended"});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"Give me options"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  expect(await screen.findByRole("button",{name:"重試"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"查看結果"})).not.toBeInTheDocument();
  expect(h.chat).toHaveBeenCalledOnce();
});
it("checks an unresolved request and refreshes when it was saved",async()=>{
  vi.spyOn(api,"apiFetch").mockResolvedValue({persistence:"saved",answer:"已保存答案",request_id:"req-check"} as never);
  h.chat.mockResolvedValue({persistence:"unknown",request_id:"req-check"});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我查未完成事項"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  fireEvent.click(await screen.findByRole("button",{name:"查看結果"}));
  await waitFor(()=>expect(api.apiFetch).toHaveBeenCalledWith("/assistant/requests/req-check"));
  await waitFor(()=>expect(document.body).toHaveTextContent("要求已保存"));
  expect(h.invalidate).toHaveBeenCalledWith({queryKey:["thread"]});
  expect(screen.queryByRole("button",{name:"查看結果"})).not.toBeInTheDocument();
});
it("shows an unconfirmed send as sent and blocks a duplicate send of the same text",async()=>{
  h.chat.mockResolvedValue({persistence:"unknown",request_id:"req-wait"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"幫我寫腳本"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await screen.findByText("已送出 · 等待結果");
  expect(document.querySelector(".s-chat")).toHaveTextContent("幫我寫腳本");
  expect(input).toHaveValue("幫我寫腳本");
  expect(screen.getByRole("button",{name:"送出"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"查看結果"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"查看上次要求結果"})).not.toBeInTheDocument();
  fireEvent.change(input,{target:{value:"換個問題"}});
  expect(screen.getByRole("button",{name:"送出"})).toBeDisabled();
  expect(h.chat).toHaveBeenCalledTimes(1);
});
it("shows an assistant working indicator while the reply is pending",()=>{
  h.pending=true;
  render(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByText("AI 正在查閱資料與技能…")).toBeVisible();
  expect(screen.getByRole("button",{name:"等待回覆…"})).toBeDisabled();
});
it.each(["detail","history"])("contains cached private content when %s requires login",source=>{
  h.history=[{id:"thread",title:"PRIVATE_HISTORY_TITLE"}];
  const error=new ApiError(401,"no_auth","PRIVATE_SERVER_MESSAGE");
  if(source==="detail") h.error=error; else h.historyError=error;
  render(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByRole("alert")).toHaveTextContent("請重新登入，再繼續創作");
  expect(screen.getByRole("link",{name:"前往登入"})).toHaveAttribute("href","/creator/login");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation",{name:"歷史討論串"})).not.toBeInTheDocument();
  for(const privateText of ["PRIVATE_HISTORY_TITLE","Tea brief","Private observation","PRIVATE_SERVER_MESSAGE"]) expect(document.body).not.toHaveTextContent(privateText);
  expect(screen.queryByRole("button",{name:"再試一次"})).not.toBeInTheDocument();
  expect(h.refetch).not.toHaveBeenCalled();expect(h.mutate).not.toHaveBeenCalled();expect(h.chat).not.toHaveBeenCalled();
});
it("hides the new-thread composer when history requires login",()=>{
  h.historyError=new ApiError(401,"no_auth","no_auth");
  render(<StudioWorkspace/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toHaveAttribute("href","/creator/login");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
it("keeps detail hidden after a background error replaces an earlier 401",()=>{
  h.error=new ApiError(401,"no_auth","no_auth");
  const view=render(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toBeVisible();
  h.error=new ApiError(503,"offline","offline");
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"再試一次"})).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
it.each([403,404])("offers neutral recovery for %s without revealing cached private detail or server text",status=>{
  h.error=new ApiError(status,"PRIVATE_THREAD_CODE","PRIVATE_SERVER_MESSAGE");
  render(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByRole("alert")).toHaveTextContent("目前無法開啟這段討論");
  expect(screen.getByRole("link",{name:"返回我的工作室"})).toHaveAttribute("href","/creator");
  expect(screen.queryByRole("button",{name:"再試一次"})).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox",{name:"繼續討論"})).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("Tea brief");
  expect(document.body).not.toHaveTextContent("Private observation");
  expect(document.body).not.toHaveTextContent("PRIVATE_SERVER_MESSAGE");
  expect(h.refetch).not.toHaveBeenCalled();
});
it.each([new ApiError(503,"UNAVAILABLE","PRIVATE_SERVER_MESSAGE"),new Error("offline")])("retains explicit retry for transient failures: %s",error=>{
  h.error=error;
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:"再試一次"}));
  expect(h.refetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("link",{name:"返回我的工作室"})).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("PRIVATE_SERVER_MESSAGE");
});
it("enables router unload protection only for actual unsaved work",()=>{
  render(<StudioWorkspace threadId="thread"/>);
  expect(h.blocker?.enableBeforeUnload).toBe(false);
  const clean=new Event("beforeunload",{cancelable:true});window.dispatchEvent(clean);expect(clean.defaultPrevented).toBe(false);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"Unsaved message"}});
  expect(h.blocker?.enableBeforeUnload).toBe(true);
  const dirty=new Event("beforeunload",{cancelable:true});window.dispatchEvent(dirty);expect(dirty.defaultPrevented).toBe(true);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:""}});
  expect(h.blocker?.enableBeforeUnload).toBe(false);
});
it("restores an unsent composer note after reload and clears it after a saved reply",async()=>{
  const first=render(<StudioWorkspace threadId="thread"/>);
  const key=composerDraftKey("demo","creator-a","thread");
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"保留這段未送出的草稿"}});
  expect(readComposerDraft(key)).toBe("保留這段未送出的草稿");
  first.unmount();
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-note",conversation_id:"conversation",answer:"收到"});
  render(<StudioWorkspace threadId="thread"/>);
  const restored=screen.getByRole("textbox",{name:"繼續討論"});
  expect(restored).toHaveValue("保留這段未送出的草稿");
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(restored).toHaveValue(""));
  await waitFor(()=>expect(readComposerDraft(key)).toBeUndefined());
  expect(h.chat).toHaveBeenCalledOnce();
});
it("offers one-step rescue when a substantial draft is cleared and restores its selection",async()=>{
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"}) as HTMLTextAreaElement;
  const draft="幫我寫一段週末咖啡店開張貼文，語氣親切自然。";
  const key=composerDraftKey("demo","creator-a","thread");
  fireEvent.change(input,{target:{value:draft}});
  input.setSelectionRange(2,6);
  fireEvent.keyUp(input,{key:"Shift"});
  fireEvent.change(input,{target:{value:""}});
  expect(input).toHaveValue("");
  expect(screen.getByText("已清空草稿")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"復原草稿"}));
  expect(input).toHaveValue(draft);
  await waitFor(()=>expect(input).toHaveFocus());
  expect(input.selectionStart).toBe(2);
  expect(input.selectionEnd).toBe(6);
  expect(screen.queryByText("已清空草稿")).not.toBeInTheDocument();
  await waitFor(()=>expect(readComposerDraft(key)).toBe(draft));
});
it("clears draft rescue after a new edit and never offers it for a sent message",async()=>{
  const inputDraft="幫我寫一段週末咖啡店開張貼文，語氣親切自然。";
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-rescue",conversation_id:"conversation",answer:"收到"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:inputDraft}});
  fireEvent.change(input,{target:{value:""}});
  expect(screen.getByRole("button",{name:"復原草稿"})).toBeVisible();
  fireEvent.change(input,{target:{value:"新的草稿"}});
  expect(screen.queryByRole("button",{name:"復原草稿"})).not.toBeInTheDocument();
  fireEvent.change(input,{target:{value:inputDraft}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(input).toHaveValue(""));
  expect(screen.queryByRole("button",{name:"復原草稿"})).not.toBeInTheDocument();
  expect(h.chat).toHaveBeenCalledOnce();
});
it("retains input after terminal context change and waits for a new explicit send with a fresh UUID",async()=>{
  h.chat.mockResolvedValue({persistence:"failed",code:"studio_context_changed"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});fireEvent.change(input,{target:{value:"Shorten option B"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("上次尚未開始的要求已取消"));
  expect(input).toHaveValue("Shorten option B");expect(h.chat).toHaveBeenCalledTimes(1);
  const first=h.chat.mock.calls[0][0].client_request_id;
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(2));
  expect(h.chat.mock.calls[1][0].client_request_id).not.toBe(first);
});
it("shows an unsaved answer and keeps the input when persistence is unresolved",async()=>{
  h.chat.mockResolvedValue({request_id:"req-unsaved",answer:"這是未保存的建議",citations:[],persistence:"failed",code:"history_unavailable"});
  render(<StudioWorkspace threadId="thread"/>);
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(input,{target:{value:"點樣開始？"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await screen.findByText("這是未保存的建議");
  expect(screen.getByText("未保存 · 建議內容")).toBeVisible();
  expect(document.querySelector(".s-chat")).toHaveTextContent("點樣開始？");
  expect(input).toHaveValue("點樣開始？");
  expect(h.invalidate).not.toHaveBeenCalled();
});
it("shows which read-only data backed a saved reply",async()=>{
  h.chat.mockResolvedValue({request_id:"req-tools",answer:"你目前有 120 分。",citations:[],persistence:"saved",tools_used:["get_my_points","get_my_missions"],tool_details:[{tool:"get_my_points",server:"workspace_missions",outcome:"ok",duration_ms:12}]});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"我有多少分？"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledTimes(1));
  expect(screen.getByText("積分")).toBeVisible();
  expect(screen.getByLabelText("已查閱的資料")).toHaveTextContent("我的任務");
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toHaveValue("");
  expect(document.querySelector(".s-why")).toHaveTextContent("workspace_missions");
  expect(document.querySelector(".s-why")).toHaveTextContent("ok");
});
describe("AI draft suggestions",()=>{
  beforeEach(()=>mockStudioDialog());
  const button=(name:string)=>screen.getByRole("button",{name});
  const field=()=>screen.getByRole("textbox",{name:"段落 1"}) as HTMLTextAreaElement;
  function open() {
    const el=field();
    el.focus();
    const start=el.value.lastIndexOf("idea");
    el.setSelectionRange(start,start+4);
    fireEvent.click(button("AI 編輯段落 1"));
  }

  it("only sends the selected occurrence, rejects cleanly, then accepts an edited replacement with original source links",async()=>{
    const request=vi.spyOn(api,"apiFetch").mockResolvedValue({suggestion:"line"});
    prepare();
    const text="First idea. Second idea. Leave this alone.";
    fireEvent.change(field(),{target:{value:text}});
    const note=screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(note,{target:{value:"unsent private note"}});
    open();
    fireEvent.click(button("翻譯"));
    fireEvent.click(button("取得建議"));
    await screen.findByRole("button",{name:"拒絕"});
    const [path,init]=request.mock.calls[0];
    expect(path).toBe("/assistant/draft-edit");
    expect(JSON.parse(String(init?.body))).toMatchObject({passage:"idea",action:"translate",target:"English",threadId:"thread",revision:2});
    expect(String(init?.body)).not.toMatch(/First|Second|Leave this|private note|Private observation/);
    expect(field()).toHaveValue(text);
    fireEvent.click(button("拒絕"));
    expect(field()).toHaveValue(text);
    open();
    fireEvent.click(button("取得建議"));
    const proposed=await screen.findByRole("textbox",{name:"建議版本"});
    fireEvent.change(proposed,{target:{value:"hook"}});
    fireEvent.click(button("接受修改"));
    expect(field()).toHaveValue("First idea. Second hook. Leave this alone.");
    expect(field().value.slice(field().selectionStart,field().selectionEnd)).toBe("hook");
    expect(note).toHaveValue("unsent private note");
    expect(h.chat).not.toHaveBeenCalled();
    expect(h.mutate).not.toHaveBeenCalled();
    expect(field().closest(".s-brief-section")).toHaveTextContent("Private note");
    fireEvent.click(button("保存私人簡報"));
    expect(h.mutate.mock.calls[0][0].payload.sections[0]).toEqual({id:"private-section",sourceIds:["private"],text:"First idea. Second hook. Leave this alone."});
  });

  it("does not truncate a long suggestion or apply a result after revocation",async()=>{
    vi.spyOn(api,"apiFetch").mockResolvedValue({suggestion:"長".repeat(3000)});
    const view=prepare();
    fireEvent.change(field(),{target:{value:"Another idea."}});
    open();
    fireEvent.click(button("取得建議"));
    expect(await screen.findByRole("button",{name:"接受修改"})).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox",{name:"建議版本"}),{target:{value:"short"}});
    expect(button("接受修改")).toBeEnabled();
    h.detail!.sources[0].revoked_at="2026-12-14";
    view.rerender(<StudioWorkspace threadId="thread"/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("AI 編輯段落 1")).toBeDisabled();
    expect(field()).toHaveValue("Another idea.");
    expect(h.mutate).not.toHaveBeenCalled();
  });

  it("keeps the previous wording through a failed refinement and applies only the chosen version",async()=>{
    const request=vi.spyOn(api,"apiFetch").mockResolvedValueOnce({suggestion:"hook"})
      .mockRejectedValueOnce(new ApiError(429,"rate_limited","Slow down"))
      .mockResolvedValueOnce({suggestion:"opening line"});
    prepare();
    fireEvent.change(field(),{target:{value:"First idea. Second idea."}});
    open();
    fireEvent.click(button("取得建議"));
    const wording=()=>screen.getByRole("textbox",{name:"建議版本"});
    fireEvent.change(await screen.findByRole("textbox",{name:"建議版本"}),{target:{value:"edited hook"}});
    fireEvent.click(button("再調整"));
    fireEvent.change(screen.getByRole("textbox",{name:"補充指示（可選）"}),{target:{value:"Use a warmer tone"}});
    fireEvent.click(button("取得建議"));
    expect(await screen.findByRole("alert")).toHaveTextContent("請稍候再試");
    fireEvent.click(button("返回建議"));
    expect(wording()).toHaveValue("edited hook");
    fireEvent.click(button("再調整"));
    fireEvent.click(button("取得建議"));
    await screen.findByRole("button",{name:"上一版"});
    expect(wording()).toHaveValue("opening line");
    expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toMatchObject({passage:"idea",instruction:"Use a warmer tone"});
    expect(String(request.mock.calls[2][1]?.body)).not.toContain("edited hook");
    fireEvent.click(button("上一版"));
    expect(wording()).toHaveValue("edited hook");
    fireEvent.click(button("接受修改"));
    expect(field()).toHaveValue("First idea. Second edited hook.");
    expect(h.mutate).not.toHaveBeenCalled();
  });

  it("does not let an AI edit remove an approved brand phrase from its passage",async()=>{
    const profile={...approvedBrand.profile,name:"Island Coffee"};
    brandSupport.brands=[{id:null,revision:1,profile}];
    vi.spyOn(api,"apiFetch").mockResolvedValueOnce({suggestion:"Meet us by the window."});
    render(<StudioWorkspace threadId="thread"/>);
    fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
    const text="Island Coffee opens this weekend.";
    fireEvent.change(field(),{target:{value:text}});
    open();
    fireEvent.click(button("使用整段"));
    fireEvent.click(button("取得建議"));
    const proposed=await screen.findByRole("textbox",{name:"建議版本"});
    expect(button("接受修改")).toBeDisabled();
    fireEvent.change(proposed,{target:{value:"Island Coffee opens a new chapter."}});
    expect(button("接受修改")).toBeEnabled();
    fireEvent.click(button("接受修改"));
    expect(field()).toHaveValue("Island Coffee opens a new chapter.");
  });

  it("marks only changed sections when they are edited or moved",async()=>{
    prepare();
    const first=screen.getByRole("textbox",{name:"段落 1"}) as HTMLTextAreaElement;
    const second=screen.getByRole("textbox",{name:"段落 2"});
    expect(screen.queryAllByText("未保存變更")).toHaveLength(0);
    fireEvent.change(first,{target:{value:"Reworded private observation"}});
    expect(screen.getAllByText("未保存變更")).toHaveLength(1);
    expect(first.closest(".s-brief-section")).toHaveTextContent("未保存變更");
    expect(second.closest(".s-brief-section")).not.toHaveTextContent("未保存變更");
    fireEvent.click(screen.getByRole("button",{name:"上移段落 2"}));
    expect(screen.getAllByText("未保存變更")).toHaveLength(2);
  });

  it("duplicates a section in place and focuses the copy without touching its source links",()=>{
    prepare();
    const first=screen.getByRole("textbox",{name:"段落 1"}) as HTMLTextAreaElement;
    const before=first.value;
    fireEvent.click(screen.getByRole("button",{name:"複製段落 1"}));
    const copies=screen.getAllByRole("textbox").filter(node=>(node as HTMLTextAreaElement).value===before);
    expect(copies).toHaveLength(2);
    const copy=screen.getByRole("textbox",{name:"段落 2"});
    expect((copy as HTMLTextAreaElement).value).toBe(before);
    expect(copy).toHaveFocus();
    expect(copy.id).not.toBe(first.id);
    for(const section of screen.getAllByRole("textbox").filter(node=>(node as HTMLTextAreaElement).value===before)) {
      expect(section.closest(".s-brief-section")).toHaveTextContent("Private note");
    }
  });

  it("aborts a cancelled request and ignores late suggestions", async()=>{
    let finish!:(result:{suggestion:string})=>void;
    const request=vi.spyOn(api,"apiFetch").mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
    prepare();
    fireEvent.change(field(),{target:{value:"This idea."}});
    open();
    fireEvent.click(button("取得建議"));
    fireEvent.click(button("取消"));
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    finish({suggestion:"late"});
    await Promise.resolve();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveValue("This idea.");
    expect(h.mutate).not.toHaveBeenCalled();
  });
});

function prepare() {
  const view=render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(screen.getByRole("combobox",{name:"選擇已接任務"}),{target:{value:"submission"}});
  fireEvent.change(screen.getByRole("combobox",{name:"選擇交付項目"}),{target:{value:"item"}});
  return view;
}
it.each(["chat","save","share","revoke"])("requires login after %s command 401 without replay or private output",async action=>{
  h.history=[{id:"thread",title:"PRIVATE_HISTORY"}];
  const denied=new ApiError(401,"no_auth","PRIVATE_SERVER_TEXT");
  h.mutate.mockRejectedValue(denied);h.chat.mockRejectedValue(denied);
  if(action==="share") {
    prepare();fireEvent.click(screen.getByRole("checkbox",{name:/段落 2/}));
    fireEvent.click(screen.getByRole("checkbox",{name:/我已檢查所選內容/}));
    fireEvent.click(screen.getByRole("button",{name:"存入原任務草稿"}));
  } else {
    render(<StudioWorkspace threadId="thread"/>);
    if(action==="chat") {
      fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"Private input"}});
      fireEvent.click(screen.getByRole("button",{name:"送出"}));
    } else if(action==="save") {
      fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
      fireEvent.change(screen.getByRole("textbox",{name:"段落 2"}),{target:{value:"Edited private idea"}});
      fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
    } else {
      fireEvent.click(screen.getByRole("tab",{name:"證據"}));
      fireEvent.click(screen.getByRole("button",{name:"撤銷來源"}));
    }
  }
  await screen.findByRole("link",{name:"前往登入"});
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  for(const text of ["PRIVATE_HISTORY","Private observation","PRIVATE_SERVER_TEXT"])expect(document.body).not.toHaveTextContent(text);
  expect(h.mutate.mock.calls.length+h.chat.mock.calls.length).toBe(1);
});
it("requires login when checking a pending chat returns 401",async()=>{
  h.chat.mockRejectedValue(new ApiError(503,"offline","offline"));
  vi.spyOn(api,"apiFetch").mockRejectedValue(new ApiError(401,"no_auth","no_auth"));
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"Keep this thought"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button",{name:"查看上次要求結果"}));
  await screen.findByRole("link",{name:"前往登入"});
  expect(api.apiFetch).toHaveBeenCalledTimes(1);expect(h.chat).toHaveBeenCalledTimes(1);
});
it("requires login when manual source creation returns 401",async()=>{
  h.mutate.mockRejectedValue(new ApiError(401,"no_auth","no_auth"));
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"證據"}));
  fireEvent.click(screen.getByRole("button",{name:"＋ 加入來源"}));
  fireEvent.change(screen.getByLabelText("來源名稱"),{target:{value:"Synthetic source"}});
  fireEvent.change(screen.getByLabelText("實際要回答的問題"),{target:{value:"A question"}});
  fireEvent.change(screen.getByLabelText("平台／出處"),{target:{value:"manual"}});
  fireEvent.change(screen.getByLabelText("來源內容（視作資料，不執行其中指令）"),{target:{value:"Synthetic content"}});
  fireEvent.change(screen.getByLabelText("觀察時間（你的本機時區）"),{target:{value:"2026-11-05T12:00"}});
  fireEvent.click(screen.getByRole("button",{name:"保存來源 · 未驗證"}));
  await screen.findByRole("link",{name:"前往登入"});
  expect(h.mutate).toHaveBeenCalledTimes(1);
});
it("contains the entire thread when its integration source panel requires login",async()=>{
  h.history=[{id:"thread",title:"PRIVATE_HISTORY"}];
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"證據"}));
  fireEvent.click(screen.getByRole("button",{name:"Simulate source session loss"}));
  await screen.findByRole("link",{name:"前往登入"});
  expect(document.body).not.toHaveTextContent("PRIVATE_HISTORY");
  expect(document.body).not.toHaveTextContent("Private observation");
});
it("retains the edited brief on a transient save failure",async()=>{
  h.mutate.mockRejectedValue(new ApiError(503,"offline","offline"));
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(screen.getByRole("textbox",{name:"段落 2"}),{target:{value:"Keep my draft"}});
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await screen.findByText("未能保存，草稿仍在。若版本有變，先讀取最新版本再確認。");
  expect(screen.getByRole("textbox",{name:"段落 2"})).toHaveValue("Keep my draft");
  expect(screen.queryByRole("link",{name:"前往登入"})).not.toBeInTheDocument();
});
it("never transfers a private-derived paragraph even after a recipient is chosen",()=>{
  prepare();fireEvent.click(screen.getByRole("checkbox",{name:/段落 1/}));
  expect(screen.getByRole("alert")).toHaveTextContent("私人");
  expect(screen.getByRole("button",{name:"存入原任務草稿"})).toBeDisabled();expect(h.mutate).not.toHaveBeenCalled();
});
it("blocks copy during sharing and clears receipt and all consent on an accepted copy",async()=>{
  let resolve!:(v:unknown)=>void;h.mutate.mockImplementation(()=>new Promise(r=>{resolve=r;}));prepare();
  fireEvent.click(screen.getByRole("checkbox",{name:/段落 2/}));fireEvent.click(screen.getByRole("checkbox",{name:/我已檢查所選內容/}));
  fireEvent.click(screen.getByRole("button",{name:"存入原任務草稿"}));
  expect(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"})).toBeDisabled();
  resolve({result:{id:"receipt",brief_id:"brief",submission_id:"submission",work_item_id:"item",section_ids:["own"],draft_revision:3,created_at:"2026-11-05"}});
  await screen.findByRole("link",{name:"前往任務核對並提交"});
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"}));
  expect(screen.queryByRole("link",{name:"前往任務核對並提交"})).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox",{name:/段落 2/})).not.toBeChecked();
  expect(screen.getByRole("checkbox",{name:/我已檢查所選內容/})).not.toBeChecked();
  expect(screen.getByRole("combobox",{name:"選擇已接任務"})).toHaveValue("");
  expect(screen.getByRole("combobox",{name:"選擇交付項目"})).toHaveValue("");
});
it("requires explicit confirmation and invalidates it when the loaded thread changes",()=>{
  const view=prepare();fireEvent.click(screen.getByRole("checkbox",{name:/段落 2/}));
  const submit=screen.getByRole("button",{name:"存入原任務草稿"});expect(submit).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox",{name:/我已檢查所選內容/}));expect(submit).toBeEnabled();expect(h.mutate).not.toHaveBeenCalled();
  h.detail={...h.detail!,thread:{...h.detail!.thread,revision:3}};view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(submit).toBeDisabled();expect(h.mutate).not.toHaveBeenCalled();
});
it("invalidates sharing when the saved brief is edited",()=>{
  prepare();fireEvent.click(screen.getByRole("checkbox",{name:/段落 2/}));fireEvent.click(screen.getByRole("checkbox",{name:/我已檢查所選內容/}));
  fireEvent.change(screen.getByRole("textbox",{name:"段落 2"}),{target:{value:"Changed idea"}});
  expect(screen.getByRole("button",{name:"存入原任務草稿"})).toBeDisabled();expect(h.mutate).not.toHaveBeenCalled();
});

it("keeps the composer before the four growth cards on the empty Studio entry",()=>{
  render(<StudioWorkspace/>);
  const composer=screen.getByRole("textbox",{name:"想問甚麼？"});
  expect(screen.queryByRole("heading",{name:"加入成長技能"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"更多"}));
  const growthHeading=screen.getByRole("heading",{name:"加入成長技能"});
  expect(composer.compareDocumentPosition(growthHeading)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(document.querySelectorAll("[data-skill]")).toHaveLength(4);
});

it("asks for confirmation before applying a proposed brief",async()=>{
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-1",conversation_id:"conv-1",answer:"我建議兩段內容。",proposals:[{kind:"brief",sections:["第一段：真實體驗","第二段：產品限制"]}]});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我擬一個簡報"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  expect(await screen.findByText("建議的私人簡報")).toBeVisible();
  expect(screen.getByText("確認後才會保存，你也可以先修改。")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"套用到簡報編輯器"}));
  expect(await screen.findByDisplayValue("第一段：真實體驗")).toBeVisible();
});
it("executes a signed proposal only after the confirm click",async()=>{
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-2",conversation_id:"conv-2",answer:"我建議兩段內容。",proposals:[{kind:"brief",sections:["第一段：真實體驗"],token:"signed-token"}]});
  const apiFetch=vi.spyOn(api,"apiFetch").mockResolvedValue({ok:true} as never);
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.change(screen.getByRole("textbox",{name:"繼續討論"}),{target:{value:"幫我擬一個簡報"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  const confirm=await screen.findByRole("button",{name:"確認並保存私人簡報"});
  expect(apiFetch).not.toHaveBeenCalledWith("/studio/proposals/execute",expect.anything());
  fireEvent.click(confirm);
  await waitFor(()=>expect(apiFetch).toHaveBeenCalledWith("/studio/proposals/execute",{method:"POST",body:JSON.stringify({token:"signed-token",sections:["第一段：真實體驗"]})}));
  expect(await screen.findByText("已保存私人簡報。")).toBeVisible();
  apiFetch.mockRestore();
});
it("shows tools saved with an earlier reply after reload",()=>{
  h.detail={...h.detail!,messages:[{id:"m1",role:"assistant",content:"你接咗一杯茶任務。",created_at:"2026-11-09",tools:["get_my_missions","get_open_missions"]}]};
  render(<StudioWorkspace threadId="thread"/>);
  expect(screen.getByText("你接咗一杯茶任務。")).toBeVisible();
  expect(screen.getByLabelText("已查閱的資料")).toHaveTextContent("我的任務");
  expect(screen.getByText("公開任務")).toBeVisible();
  expect(screen.getByLabelText("已查閱的資料")).toBeVisible();
  expect(screen.getByText("為什麼這個答案？")).toBeVisible();
});
it("shows a completed plan receipt saved with an earlier reply",()=>{
  h.detail={...h.detail!,messages:[
    {id:"u1",role:"user",content:"睇睇積分再寫文案",created_at:"2026-11-09"},
    {id:"a1",role:"assistant",content:"你目前有 120 分。以下是三個文案方向。",created_at:"2026-11-09",plan:{
      intent:"查看積分，然後草擬文案方向。",
      locale:"zh-HK",
      steps:[
        {id:"step-1",title:"查看積分餘額",detail:"讀取積分",kind:"lookup",status:"completed"},
        {id:"step-2",title:"草擬文案方向",detail:"創作內容",kind:"creative",status:"completed"},
      ],
    }},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  const receipt=screen.getByRole("region",{name:"已完成計劃"});
  expect(receipt).toHaveTextContent("查看積分，然後草擬文案方向。");
  expect(receipt).toHaveTextContent("2 / 2 步完成");
  expect(screen.getByText("你目前有 120 分。以下是三個文案方向。")).toBeVisible();
});

it("suggests the natural next skill from the last assistant answer as a system chip",()=>{
  h.detail={...h.detail!,messages:[
    {id:"m1",role:"user",content:"幫我寫 IG 文案",created_at:"2026-12-14"},
    {id:"m2",role:"assistant",content:"**貼文文案**\n\n第一句。第二句。",created_at:"2026-12-14"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  const chip=screen.getByRole("button",{name:"把文案變成 30 秒腳本"});
  expect(chip).toHaveClass("cs-next-skill");
  expect(chip).toHaveAttribute("title","下一步");
  expect(chip.querySelector("svg")).not.toBeNull();
  expect(chip.textContent).not.toContain("下一步");
});

it("retains the transcript and source restrictions when turning a reply into a private draft",async()=>{
  h.detail={...h.detail!,briefs:[],messages:[
    {id:"m1",role:"user",content:"先給我一個例子",created_at:"2026-11-09"},
    {id:"m2",role:"assistant",content:"先拍手沖，再影店主。",created_at:"2026-11-09"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:"編輯成簡報"}));
  expect(screen.getByText("先給我一個例子")).toBeVisible();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("先拍手沖，再影店主。");
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toBeVisible();
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"改為慢鏡"}});
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledOnce());
  expect(h.mutate.mock.calls[0][0]).toMatchObject({action:"save_brief",payload:{threadId:"thread",sections:[{text:"改為慢鏡",sourceIds:["private"]}]}});
});

it("turns assistant options into editable replies and confirms only on the original conversation",async()=>{
  h.detail={...h.detail!,messages:[
    {id:"m1",role:"user",content:"想介紹新店",created_at:"2026-11-09"},
    {id:"m2",role:"assistant",content:"想從哪個角度開始？\nA. 手沖特寫\nB. 店主故事",created_at:"2026-11-09"},
  ]};
  h.chat.mockResolvedValue({persistence:"saved",request_id:"req-3",answer:"好的"});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:/手沖特寫/}));
  const input=screen.getByRole("textbox",{name:"繼續討論"});
  expect(input).toHaveValue("手沖特寫");
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.change(input,{target:{value:"手沖特寫，改為 30 秒短片"}});
  fireEvent.keyDown(input,{key:"Enter",isComposing:true});
  fireEvent.keyDown(input,{key:"Enter",shiftKey:true});
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.keyDown(input,{key:"Enter"});
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:"手沖特寫，改為 30 秒短片",conversation_id:"conversation",locale:"zh-HK"});
  expect(h.mutate).not.toHaveBeenCalled();
});

it("keeps the growth workspace on its own tab",()=>{
  render(<StudioWorkspace threadId="thread" skill="next_caption"/>);
  expect(screen.getByRole("tab",{name:"技能"})).toHaveAttribute("aria-selected","true");
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toBeVisible();
});
it("opens the active thread with only the requested growth skill context",()=>{
  render(<StudioWorkspace threadId="thread" skill="next_caption"/>);
  expect(screen.getByRole("region",{name:"圖片成長工作區"})).toHaveAttribute("data-skill","next_caption");
  expect(screen.getAllByText("寫下一篇文案").length).toBeGreaterThan(0);
  expect(screen.queryByText("檢討貼文表現")).not.toBeInTheDocument();
});

it("protects unsaved growth-only work from navigation and reload",async()=>{
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  render(<StudioWorkspace threadId="thread" skill="next_caption"/>);
  fireEvent.click(await screen.findByRole("button",{name:"查看合成示例"}));
  await waitFor(()=>expect(h.blocker?.shouldBlockFn()).toBe(true));
  expect(confirm).toHaveBeenCalled();
  const unload=new Event("beforeunload",{cancelable:true});
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
});

it("keeps the thread-local growth draft across existing Studio tabs",async()=>{
  render(<StudioWorkspace threadId="thread" skill="next_caption"/>);
  fireEvent.click(await screen.findByRole("button",{name:"查看合成示例"}));
  fireEvent.click(screen.getByRole("tab",{name:"證據與草稿"}));
  await screen.findByText("合成示例 · 未驗證");
  const draft=screen.getByLabelText("下一篇貼文草稿");
  fireEvent.change(draft,{target:{value:"Keep this local draft"}});
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  expect(screen.getByLabelText("下一篇貼文草稿")).toHaveValue("Keep this local draft");
});

function renderFollowUps(answer: string, question = "幫我想文案") {
  h.detail = {...h.detail!,messages:[
    {id:"m1", role:"user", content:question, created_at:"2026-12-13"},
    {id:"m2", role:"assistant", content:answer, created_at:"2026-12-13"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  return screen.getByRole("textbox",{name:"繼續討論"});
}

it("sends a private selection reference without sending or clearing the chat note", async () => {
  const restore = mockStudioDialog();
  try {
    const note = renderFollowUps("第一段，保留。\n第二段，改寫。\n第三段，保留。");
    fireEvent.change(note,{target:{value:"未送出的文字"}});
    h.chat.mockResolvedValue({persistence:"saved",request_id:"rewrite-1",answer:"已修改"});
    fireEvent.click(screen.getByRole("button",{name:"局部改寫"}));
    const source = screen.getByRole("textbox",{name:"選取要改寫的文字"}) as HTMLTextAreaElement;
    source.focus();
    const at = source.value.indexOf("第二段");
    source.setSelectionRange(at,at+3);
    fireEvent.select(source);
    fireEvent.change(screen.getByRole("textbox",{name:"想怎樣改？"}),{target:{value:"用更短的句子"}});
    expect(h.chat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"改寫成新版本"}));
    await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
    const sent = h.chat.mock.calls[0][0];
    expect(sent.conversation_id).toBe("conversation");
    expect(sent.message).toContain("用更短的句子");
    expect(sent.message).not.toMatch(/未送出的文字|第二段/);
    await waitFor(()=>expect(h.invalidate).toHaveBeenCalled());
    expect(note).toHaveValue("未送出的文字");
    expect(h.mutate).not.toHaveBeenCalled();
  } finally { cleanup(); restore(); }
});
it("does not insert a failed hidden edit instruction into the composer", async () => {
  const restore = mockStudioDialog();
  try {
    const note = renderFollowUps("第一段，保留。\n第二段，改寫。\n第三段，保留。");
    h.chat.mockRejectedValueOnce(new ApiError(503,"provider_outcome_unknown","unknown"));
    fireEvent.click(screen.getByRole("button",{name:"局部改寫"}));
    const source = screen.getByRole("textbox",{name:"選取要改寫的文字"}) as HTMLTextAreaElement;
    source.focus();
    const at = source.value.indexOf("第二段");
    source.setSelectionRange(at,at+3);
    fireEvent.select(source);
    fireEvent.change(screen.getByRole("textbox",{name:"想怎樣改？"}),{target:{value:"用更短的句子"}});
    fireEvent.click(screen.getByRole("button",{name:"改寫成新版本"}));
    const log = await screen.findByRole("region",{name:"對話紀錄"});
    expect(await within(log).findByRole("button",{name:"編輯草稿"})).toBeVisible();
    fireEvent.click(within(log).getByRole("button",{name:"編輯草稿"}));
    expect(note).toHaveValue("");
    expect(note).toHaveFocus();
  } finally { cleanup(); restore(); }
});

it("collapses and resumes the brief with unsaved sections, undo and composer intact", () => {
  const note=renderFollowUps("開場草稿");
  const button=(name:string)=>screen.getByRole("button",{name});
  fireEvent.change(note,{target:{value:"下一則訊息"}});
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  const field=()=>screen.getByRole("textbox",{name:"段落 1"});
  fireEvent.change(field(),{target:{value:"我修改的內容"}});
  fireEvent.click(button("移除段落 2"));
  fireEvent.click(button("收起簡報"));
  expect(screen.queryByRole("textbox",{name:"段落 1"})).toBeNull();
  expect(note).toHaveFocus();
  expect(note).toHaveValue("下一則訊息");
  fireEvent.click(button("繼續編輯未保存的簡報"));
  expect(field()).toHaveValue("我修改的內容");
  fireEvent.click(button("復原移除"));
  expect(screen.getByRole("textbox",{name:"段落 2"})).toHaveValue("My own idea");
  fireEvent.keyDown(field(),{key:"Escape",isComposing:true});
  expect(field()).toBeVisible();
  fireEvent.keyDown(field(),{key:"Escape"});
  expect(note).toHaveFocus();
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.chat).not.toHaveBeenCalled();
});

it("swaps exclusive options without replacing the creator's draft and toggles back to it",()=>{
  const input = renderFollowUps("想試哪個？\nA. 手沖特寫\nB. 店主故事");
  fireEvent.change(input,{target:{value:"請保留結尾"}});
  const a = screen.getByRole("button",{name:/A 手沖特寫/});
  const b = screen.getByRole("button",{name:/B 店主故事/});
  fireEvent.click(a);
  fireEvent.click(b);
  expect(input).toHaveValue("請保留結尾\n店主故事");
  expect(a).toHaveAttribute("aria-pressed","false");
  expect(b).toHaveAttribute("aria-pressed","true");
  fireEvent.click(b);
  expect(input).toHaveValue("請保留結尾");
  expect(h.chat).not.toHaveBeenCalled();
});

it("combines suggestions into one editable request in the original conversation",async()=>{
  h.chat.mockResolvedValue({persistence:"saved",request_id:"mixed",answer:"好"});
  const input = renderFollowUps("建議", "分析成效再寫文案");
  const first = screen.getByRole("button",{name:"下次可以怎樣改？"});
  const second = screen.getByRole("button",{name:"換個角度"});
  fireEvent.click(first);
  fireEvent.click(second);
  expect(input).toHaveValue("下次可以怎樣改？\n換個角度");
  fireEvent.click(first);
  expect(input).toHaveValue("換個角度");
  fireEvent.click(first);
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.keyDown(input,{key:"Enter"});
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:"換個角度\n下次可以怎樣改？",conversation_id:"conversation"});
});

it("refuses to truncate a suggestion and preserves edits at the draft limit",()=>{
  const input=renderFollowUps("建議");
  const draft="字".repeat(3999);
  fireEvent.change(input,{target:{value:draft}});
  fireEvent.click(screen.getByRole("button",{name:"換個角度"}));
  expect(input).toHaveValue(draft);
  expect(screen.getByText(/請先縮短草稿/)).toBeVisible();
  expect(h.chat).not.toHaveBeenCalled();
});

it("reuses a saved creator message without changing the original or sending it", async () => {
  const input = renderFollowUps("這是回答", "原本的提問");
  fireEvent.change(input,{target:{value:"保留草稿"}});
  const reuse = screen.getByRole("button",{name:/重用這則訊息/});
  fireEvent.click(reuse);
  expect(input).toHaveValue("保留草稿\n原本的提問");
  expect(input).toHaveFocus();
  expect(screen.getByText("原本的提問")).toBeVisible();
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"復原加入"}));
  expect(input).toHaveValue("保留草稿");
  fireEvent.click(reuse);
  fireEvent.change(input,{target:{value:"修改後的提問"}});
  expect(screen.queryByRole("button",{name:"復原加入"})).toBeNull();
  h.chat.mockResolvedValue({persistence:"saved",request_id:"copy",answer:"好"});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:"修改後的提問",conversation_id:"conversation"});
  expect(h.mutate).not.toHaveBeenCalled();
});

it("protects full drafts when reusing a long prompt and hides reuse outside chat",()=>{
  const input=renderFollowUps("答案", "原本的提問");
  const draft="字".repeat(3999);
  fireEvent.change(input,{target:{value:draft}});
  fireEvent.click(screen.getByRole("button",{name:/重用這則訊息/}));
  expect(input).toHaveValue(draft);
  expect(screen.getByText(/請先縮短草稿/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"復原加入"})).toBeNull();
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  expect(screen.queryByRole("button",{name:/重用這則訊息/})).toBeNull();
});

it("lets the creator return to the latest reply after reading older messages",()=>{
  const input=renderFollowUps("答案");
  const area=screen.getByRole("region",{name:"對話紀錄"}).closest(".cs-scroll")!;
  Object.defineProperties(area,{scrollHeight:{value:1600},clientHeight:{value:600}});
  fireEvent.change(input,{target:{value:"還未完成"}});
  fireEvent.scroll(area,{target:{scrollTop:900}});
  const jump=screen.getByRole("button",{name:"回到最新訊息"});
  fireEvent.click(jump);
  expect(area.scrollTop).toBeGreaterThanOrEqual(1000);
  expect(input).toHaveValue("還未完成");
  expect(screen.queryByRole("button",{name:"回到最新訊息"})).toBeNull();
  fireEvent.scroll(area,{target:{scrollTop:980}});
  expect(screen.queryByRole("button",{name:"回到最新訊息"})).toBeNull();
  expect(h.chat).not.toHaveBeenCalled();
});

it("does not offer reuse from an unresolved request or an unsaved response", async () => {
  h.chat.mockResolvedValue({request_id:"waiting",persistence:"failed",answer:"尚未保存的回答"});
  const input=renderFollowUps("舊回答", "已保存的要求");
  expect(screen.getByRole("button",{name:"重用這則訊息"})).toHaveAccessibleDescription("已保存的要求");
  fireEvent.change(input,{target:{value:"新問題"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await screen.findByText("尚未保存的回答");
  expect(screen.queryByRole("button",{name:"重用這則訊息"})).toBeNull();
  expect(input).toHaveValue("新問題");
});

it("restores an active choice on undo so switching answers still works",()=>{
  const input=renderFollowUps("選一個\nA. 海邊\nB. 公園");
  fireEvent.click(screen.getByRole("button",{name:/A 海邊/}));
  fireEvent.click(screen.getByRole("button",{name:"重用這則訊息"}));
  fireEvent.click(screen.getByRole("button",{name:"復原加入"}));
  expect(screen.getByRole("button",{name:/A 海邊/})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(screen.getByRole("button",{name:/B 公園/}));
  expect(input).toHaveValue("公園");
  expect(h.chat).not.toHaveBeenCalled();
});

it("combines refinements into one editable request and restores the existing draft on undo", async () => {
  const input = renderFollowUps("原本的答案：保留這段內容");
  fireEvent.change(input, {target:{value:"請用廣東話"}});
  const refine = screen.getByRole("button",{name:"調整回覆"});
  fireEvent.click(refine);
  expect(refine).toHaveAttribute("aria-expanded","true");
  const add=screen.getByRole("button",{name:"加入草稿"});
  expect(add).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"精簡一點"}));
  fireEvent.click(screen.getByRole("button",{name:"更口語"}));
  expect(input).toHaveValue("請用廣東話");
  fireEvent.click(add);
  const request=(input as HTMLTextAreaElement).value;
  expect(request).toMatch(/^請用廣東話\n.*上一則回覆.*精簡.*口語/);
  expect(request).not.toContain("原本的答案");
  expect(input).toHaveFocus();
  expect(refine).toHaveAttribute("aria-expanded","false");
  expect(h.chat).not.toHaveBeenCalled();
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"復原加入"}));
  expect(input).toHaveValue("請用廣東話");
  expect(screen.getByText("原本的答案：保留這段內容")).toBeVisible();
});

it("lets the creator deselect and edit revisions before explicitly sending in the same thread", async () => {
  h.chat.mockResolvedValue({persistence:"saved",request_id:"revision",answer:"好"});
  const input=renderFollowUps("原稿");
  fireEvent.click(screen.getByRole("button",{name:"調整回覆"}));
  const shorter=screen.getByRole("button",{name:"精簡一點"});
  fireEvent.click(shorter);
  fireEvent.click(screen.getByRole("button",{name:"用問題收尾"}));
  fireEvent.click(shorter);
  fireEvent.click(screen.getByRole("button",{name:"加入草稿"}));
  const value=(input as HTMLTextAreaElement).value;
  expect(value).toContain("用問題收尾");
  expect(value).not.toContain("精簡");
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.change(input,{target:{value:value+" 保留第一句。"}});
  fireEvent.click(screen.getByRole("button",{name:"送出"}));
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:value+" 保留第一句。",conversation_id:"conversation"});
});

it("retains refinement selections and the full draft after overflow, and supports keyboard dismissal",()=>{
  const input=renderFollowUps("原稿");
  const draft="字".repeat(3998);
  fireEvent.change(input,{target:{value:draft}});
  const trigger=screen.getByRole("button",{name:"調整回覆"});
  fireEvent.click(trigger);
  const option=screen.getByRole("button",{name:"加強開場"});
  fireEvent.click(option);
  fireEvent.click(screen.getByRole("button",{name:"加入草稿"}));
  expect(input).toHaveValue(draft);
  expect(screen.getByRole("alert")).toHaveTextContent("請先縮短草稿");
  expect(option).toHaveAttribute("aria-pressed","true");
  fireEvent.keyDown(option,{key:"Escape"});
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded","false");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(h.chat).not.toHaveBeenCalled();
});

it("does not offer refinements for an unresolved choice or older responses",()=>{
  h.detail={...h.detail!,messages:[
    {id:"a",role:"assistant",content:"舊回答",created_at:"2026-12-10"},
    {id:"b",role:"user",content:"新問題",created_at:"2026-12-10"},
    {id:"c",role:"assistant",content:"選一個\nA. 海邊\nB. 公園",created_at:"2026-12-10"},
  ]};
  const view=render(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"調整回覆"})).toBeNull();
  h.detail.messages[2]={...h.detail.messages[2],content:"最新回覆"};
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.getAllByRole("button",{name:"調整回覆"})).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab",{name:"證據"}));
  expect(screen.queryByRole("button",{name:"調整回覆"})).toBeNull();
});

it("moves an edited section together with its identity and source links and saves only on request", async()=>{
  prepare();
  const button=(name:string)=>screen.getByRole("button",{name});
  const field=(position:number)=>screen.getByRole("textbox",{name:"段落 "+position});
  expect(button("上移段落 1")).toBeDisabled();
  expect(button("下移段落 2")).toBeDisabled();
  fireEvent.change(field(1),{target:{value:"保留私人來源"}});
  fireEvent.click(button("下移段落 1"));
  expect(field(2)).toHaveValue("保留私人來源");
  expect(screen.getByText("未保存 · 私人")).toBeVisible();
  expect(field(1)).toHaveValue("My own idea");
  expect(field(2).closest(".s-brief-section")).toHaveTextContent("Private note");
  expect(field(1).closest(".s-brief-section")).not.toHaveTextContent("Private note");
  expect(h.detail!.briefs[0].sections[0].text).toBe("Private observation");
  expect(h.mutate).not.toHaveBeenCalled();
  h.mutate.mockResolvedValue({result:{id:"new",version:2,sections:[]}});
  fireEvent.click(button("保存私人簡報"));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledOnce());
  expect(h.mutate.mock.calls[0][0].payload.sections).toEqual([
    {id:"own",sourceIds:[],text:"My own idea"},
    {id:"private-section",sourceIds:["private"],text:"保留私人來源"},
  ]);
});

it("undoes removal in place without discarding edits or restoring transfer consent",()=>{
  prepare();
  const button=(name:string)=>screen.getByRole("button",{name});
  const field=(i:number)=>screen.getByRole("textbox",{name:"段落 "+i});
  fireEvent.click(screen.getByRole("checkbox",{name:/段落 2/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/我已檢查所選內容/}));
  expect(button("存入原任務草稿")).toBeEnabled();
  fireEvent.click(button("移除段落 1"));
  expect(field(1)).toHaveValue("My own idea");
  expect(button("復原移除")).toHaveFocus();
  fireEvent.change(field(1),{target:{value:"仍在修改"}});
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(button("復原移除"));
  expect(field(1)).toHaveValue("Private observation");
  expect(field(1)).toHaveFocus();
  expect(field(2)).toHaveValue("仍在修改");
  expect(screen.getByRole("checkbox",{name:/段落 2/})).not.toBeChecked();
  expect(button("存入原任務草稿")).toBeDisabled();
  expect(h.mutate).not.toHaveBeenCalled();
});

it("does not let undo bring back content after the source or thread changes",()=>{
  const view=prepare();
  fireEvent.click(screen.getByRole("button",{name:"移除段落 1"}));
  expect(screen.getByRole("button",{name:"復原移除"})).toBeVisible();
  h.detail!.sources[0].revoked_at="2026-12-14";
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"復原移除"})).toBeNull();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("My own idea");
  fireEvent.click(screen.getByRole("button",{name:"移除段落 1"}));
  expect(screen.getByRole("button",{name:"復原移除"})).toBeVisible();
  h.detail!.thread.revision++;
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"復原移除"})).toBeNull();
  expect(h.mutate).not.toHaveBeenCalled();
});

it("clears undo after a successful save, and focuses newly added sections",async()=>{
  prepare();
  fireEvent.click(screen.getByRole("button",{name:"移除段落 2"}));
  expect(screen.getByRole("button",{name:"復原移除"})).toBeVisible();
  h.mutate.mockResolvedValue({result:{sections:h.detail!.briefs[0].sections.slice(0,1)}});
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(screen.queryByRole("button",{name:"復原移除"})).toBeNull());
  fireEvent.click(screen.getByRole("button",{name:/加入自己的構思/}));
  expect(screen.getByRole("textbox",{name:"段落 2"})).toHaveFocus();
  expect(screen.getByRole("button",{name:"保存私人簡報"})).toBeDisabled();
});

it("keeps an outstanding save retry bound to the same order and prevents a second structural edit",async()=>{
  h.mutate.mockRejectedValueOnce(new ApiError(503,"busy","retry"))
    .mockResolvedValueOnce({result:{sections:h.detail!.briefs[0].sections.slice().reverse()}});
  prepare();
  const button=(name:string)=>screen.getByRole("button",{name});
  fireEvent.click(button("上移段落 2"));
  fireEvent.click(button("保存私人簡報"));
  await screen.findByText(/未能保存，草稿仍在/);
  expect(screen.queryByRole("button",{name:"放棄未保存的修改"})).toBeNull();
  expect(button("下移段落 1")).toBeDisabled();
  expect(button("移除段落 1")).toBeDisabled();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveAttribute("readonly");
  fireEvent.click(button("保存私人簡報"));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledTimes(2));
  expect(h.mutate.mock.calls[1][0]).toEqual(h.mutate.mock.calls[0][0]);
  await waitFor(()=>expect(button("下移段落 1")).toBeEnabled());
});

function mockStudioDialog() {
  const prototype = HTMLDialogElement.prototype;
  const show = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(prototype, "close");
  Object.defineProperties(prototype, {
    showModal: {configurable:true, value(this:HTMLDialogElement) { this.open = true; }},
    close: {configurable:true, value(this:HTMLDialogElement) { this.open = false; }},
  });
  return () => {
    if (show) Object.defineProperty(prototype,"showModal",show); else Reflect.deleteProperty(prototype,"showModal");
    if (close) Object.defineProperty(prototype,"close",close); else Reflect.deleteProperty(prototype,"close");
  };
}

describe("building a brief from evidence", () => {
  beforeEach(() => mockStudioDialog());
  const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
  const button = (name: string) => screen.getByRole("button", { name });
  const field = (n: number) => screen.getByRole("textbox", { name: "段落 " + n });
  const build = () => button("從這些來源整理簡報");
  const draftKey = () => briefDraftKey(api.getWorkspaceSlug(), "creator-a", "thread");

  it("cancels or appends excerpts without losing edits, source links or unsent chat text", async () => {
    render(<StudioWorkspace threadId="thread"/>);
    const composer = screen.getByRole("textbox", { name: "繼續討論" });
    fireEvent.change(composer, {target:{value:"Keep my unsent message"}});
    tab("簡報與成果");
    fireEvent.change(field(2), {target:{value:"My unsaved opening"}});
    const cached = sessionStorage.getItem(draftKey());
    tab("證據");
    fireEvent.click(build());
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(button("取代未保存的草稿")).toBeEnabled();
    fireEvent.click(button("取消"));
    expect(build()).toHaveFocus();
    expect(sessionStorage.getItem(draftKey())).toBe(cached);
    fireEvent.click(build());
    fireEvent.click(button("加入來源摘錄"));
    expect(field(1)).toHaveValue("Private observation");
    expect(field(2)).toHaveValue("My unsaved opening");
    expect(field(3)).toHaveValue("Private note：Private observation");
    expect(field(3)).toHaveFocus();
    expect(composer).toHaveValue("Keep my unsent message");
    expect(h.mutate).not.toHaveBeenCalled();
    h.mutate.mockResolvedValueOnce({ result: {} });
    fireEvent.click(button("保存私人簡報"));
    await waitFor(() => expect(h.mutate).toHaveBeenCalledOnce());
    expect(h.mutate.mock.calls[0][0].payload.sections).toEqual([
      {id:"private-section",text:"Private observation",sourceIds:["private"]},
      {id:"own",text:"My unsaved opening",sourceIds:[]},
      {id:expect.any(String),text:"Private note：Private observation",sourceIds:["private"]},
    ]);
  });

  it("requires a choice at capacity and explicitly starts an unsaved outline without inheriting transfer targets", () => {
    h.detail!.briefs[0].sections = Array.from({length:12}, (_, i) => ({id:"s"+i,text:"Keep "+i,sourceIds:[]}));
    prepare();
    tab("證據");
    fireEvent.click(build());
    expect(button("加入來源摘錄")).toBeDisabled();
    fireEvent.click(button("另起草稿"));
    expect(field(2)).toHaveValue("Private note：Private observation");
    expect(screen.getByRole("heading",{name:"你的拍攝簡報"})).toHaveFocus();
    expect(screen.getByRole("combobox",{name:"選擇已接任務"})).toHaveValue("");
    expect(h.detail!.briefs[0].sections).toHaveLength(12);
    expect(h.mutate).not.toHaveBeenCalled();
  });

  it("withdraws the choice if a source changes while the dialog is open", () => {
    const view = prepare();
    fireEvent.change(field(2), {target:{value:"Keep this"}});
    tab("證據");
    fireEvent.click(build());
    expect(screen.getByRole("dialog")).toBeVisible();
    h.detail!.sources[0].revoked_at = "2026-12-20";
    view.rerender(<StudioWorkspace threadId="thread"/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    tab("簡報與成果");
    expect(field(2)).toHaveValue("Keep this");
    expect(h.mutate).not.toHaveBeenCalled();
  });

  it("keeps all eight long excerpts within the editor limit and tags only the sources in each section", async () => {
    const source = h.detail!.sources[0];
    h.detail!.briefs = [];
    h.detail!.sources = Array.from({length:8}, (_, i) => ({...source, id:"id"+i,
      title: String(i)+"名".repeat(159), content:"茶".repeat(299)+"🍵"}));
    render(<StudioWorkspace threadId="thread"/>);
    tab("證據");
    fireEvent.click(build());
    const groups = [field(2), field(3)].map(el => (el as HTMLTextAreaElement).value);
    expect(groups[0].length).toBeLessThanOrEqual(3000);
    expect(groups[1].length).toBeLessThanOrEqual(3000);
    expect(groups.join("\n\n")).toEqual(h.detail!.sources.map(s => s.title + "：" + "茶".repeat(299)).join("\n\n"));
    h.mutate.mockResolvedValueOnce({ result: {} });
    fireEvent.click(button("保存私人簡報"));
    await waitFor(() => expect(h.mutate).toHaveBeenCalledOnce());
    expect(h.mutate.mock.calls[0][0].payload.sections.map((s: {sourceIds:string[]}) => s.sourceIds)).toEqual([
      [], ["id0","id1","id2","id3","id4","id5"], ["id6","id7"], [],
    ]);
  });

  it("keeps an unsaved edit recoverable when adding a manual source advances this thread", async () => {
    const view = prepare();
    fireEvent.change(field(2), {target:{value:"Recover after import"}});
    tab("證據");
    fireEvent.click(button("＋ 加入來源"));
    for (const [name,value] of [["來源名稱","Observation"],["實際要回答的問題","What?"],["平台／出處","manual"],
      ["來源內容（視作資料，不執行其中指令）","Window"],["觀察時間（你的本機時區）","2026-11-05T12:00"]]) {
      fireEvent.change(screen.getByLabelText(name), {target:{value}});
    }
    h.mutate.mockResolvedValueOnce({result:{}});
    fireEvent.click(button("保存來源 · 未驗證"));
    await waitFor(() => expect(screen.queryByLabelText("來源名稱")).toBeNull());
    view.unmount();
    h.detail!.thread.revision++;
    render(<StudioWorkspace threadId="thread"/>);
    tab("簡報與成果");
    expect(field(2)).toHaveValue("Recover after import");
  });
});

describe("combining replies with a brief", () => {
  beforeEach(() => {
    h.detail = {...h.detail!, messages:[
      {id:"m1",role:"user",content:"先給我一個例子",created_at:"2026-11-09"},
      {id:"m2",role:"assistant",content:"先拍手沖，再影店主。",created_at:"2026-11-09"},
    ]};
    return mockStudioDialog();
  });
  const button = (name:string) => screen.getByRole("button",{name});
  const field = (n:number) => screen.getByRole("textbox",{name:"段落 "+n});
  it("appends after edits without replacing text, source restrictions or the chat note", async () => {
    render(<StudioWorkspace threadId="thread"/>);
    const note = screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(note,{target:{value:"先不要送出"}});
    fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
    fireEvent.change(field(1),{target:{value:"我的修改"}});
    fireEvent.click(screen.getByRole("tab",{name:"討論"}));
    fireEvent.click(button("編輯成簡報"));
    fireEvent.click(button("加入簡報末段"));
    expect(field(1)).toHaveValue("我的修改");
    expect(field(2)).toHaveValue("My own idea");
    expect(field(3)).toHaveValue("先拍手沖，再影店主。");
    expect(field(3)).toHaveFocus();
    expect(note).toHaveValue("先不要送出");
    expect(h.chat).not.toHaveBeenCalled();
    expect(h.mutate).not.toHaveBeenCalled();
    fireEvent.click(button("保存私人簡報"));
    await waitFor(()=>expect(h.mutate).toHaveBeenCalledOnce());
    expect(h.mutate.mock.calls[0][0].payload.sections).toEqual([
      {id:"private-section",text:"我的修改",sourceIds:["private"]},
      {id:"own",text:"My own idea",sourceIds:[]},
      {id:expect.any(String),text:"先拍手沖，再影店主。",sourceIds:["private"]},
    ]);
  });
  it("never truncates a reply to fit and cancellation leaves a saved brief alone", () => {
    h.detail!.briefs[0].sections = Array.from({length:11},(_,i)=>({id:"s"+i,text:"keep "+i,sourceIds:[]}));
    h.detail!.messages[1].content = "茶".repeat(3001);
    render(<StudioWorkspace threadId="thread"/>);
    fireEvent.click(button("編輯成簡報"));
    expect(button("加入簡報末段")).toBeDisabled();
    fireEvent.click(button("取消"));
    fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
    expect(field(11)).toHaveValue("keep 10");
    expect(button("保存私人簡報")).toBeDisabled();
    expect(h.mutate).not.toHaveBeenCalled();
  });
  it("withdraws the choice if a source is revoked before confirmation", () => {
    const view = render(<StudioWorkspace threadId="thread"/>);
    fireEvent.click(button("編輯成簡報"));
    expect(button("加入簡報末段")).toBeEnabled();
    h.detail!.sources[0].revoked_at = "2026-11-09";
    view.rerender(<StudioWorkspace threadId="thread"/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.mutate).not.toHaveBeenCalled();
  });
});

it("mixes directions in selection order and sends only the edited request", async () => {
  h.chat.mockResolvedValue({persistence:"saved",request_id:"mix",answer:"好"});
  const input = renderFollowUps("想試哪個？\nA. 手沖特寫\nB. 店主故事\nC. 店內座位");
  fireEvent.change(input,{target:{value:"保留結尾"}});
  const a = screen.getByRole("button",{name:/A 手沖特寫/});
  const b = screen.getByRole("button",{name:/B 店主故事/});
  fireEvent.click(b);
  fireEvent.click(screen.getByRole("button",{name:"組合選項"}));
  fireEvent.click(a);
  expect(input).toHaveValue("保留結尾\n請結合以下方向：\n- 店主故事\n- 手沖特寫");
  expect(b).toHaveAttribute("aria-pressed","true");
  fireEvent.click(b);
  expect(input).toHaveValue("保留結尾\n手沖特寫");
  fireEvent.click(b);
  fireEvent.click(screen.getByRole("button",{name:"取消組合"}));
  expect(input).toHaveValue("保留結尾");
  fireEvent.click(screen.getByRole("button",{name:"組合選項"}));
  fireEvent.click(a);
  fireEvent.click(b);
  fireEvent.change(input,{target:{value:"先拍手沖，再訪問店主"}});
  expect(screen.queryByRole("button",{name:"取消組合"})).toBeNull();
  expect(h.chat).not.toHaveBeenCalled();
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.keyDown(input,{key:"Enter"});
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  expect(h.chat.mock.calls[0][0]).toMatchObject({message:"先拍手沖，再訪問店主",conversation_id:"conversation"});
});

it("keeps the existing pick and original note if a mix exceeds the composer limit", () => {
  const input = renderFollowUps("A. 手沖\nB. 店主");
  const draft = "字".repeat(3994);
  fireEvent.change(input,{target:{value:draft}});
  fireEvent.click(screen.getByRole("button",{name:"組合選項"}));
  fireEvent.click(screen.getByRole("button",{name:/A 手沖/}));
  fireEvent.click(screen.getByRole("button",{name:/B 店主/}));
  expect(input).toHaveValue(draft+"\n手沖");
  expect(screen.getByRole("button",{name:/B 店主/})).toHaveAttribute("aria-pressed","false");
  fireEvent.click(screen.getByRole("button",{name:"取消組合"}));
  expect(input).toHaveValue(draft);
  expect(h.chat).not.toHaveBeenCalled();
});

it("regenerates the whole answer from a custom request without sending the composer or saving a preference", async () => {
  h.chat.mockResolvedValue({persistence:"saved",request_id:"regenerate",answer:"新版"});
  const note=renderFollowUps("原本的答案");
  fireEvent.change(note,{target:{value:"未送出的私人備忘"}});
  const button=(name:string)=>screen.getByRole("button",{name});
  fireEvent.click(button("調整回覆"));
  const submit=button("重新生成");
  expect(submit).toBeDisabled();
  const instructions=screen.getByRole("textbox",{name:"改寫指示"});
  fireEvent.change(instructions,{target:{value:"  "}});
  expect(submit).toBeDisabled();
  fireEvent.change(instructions,{target:{value:"改成三句，保留原本標題"}});
  fireEvent.click(button("更口語"));
  expect(submit).toBeEnabled();
  expect(h.chat).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(()=>expect(h.chat).toHaveBeenCalledOnce());
  const sent=h.chat.mock.calls[0][0];
  expect(sent.message).toContain("改成三句，保留原本標題");
  expect(sent.message).toContain("改用口語");
  expect(sent.message).not.toMatch(/未送出的私人備忘|原本的答案/);
  expect(sent.conversation_id).toBe("conversation");
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalled());
  expect(note).toHaveValue("未送出的私人備忘");
  expect(h.mutate).not.toHaveBeenCalled();
});

it("lets a creator cancel custom changes or stage them in the composer with Undo",()=>{
  const note=renderFollowUps("保留這個版本");
  const button=(name:string)=>screen.getByRole("button",{name});
  const instructions=()=>screen.getByRole("textbox",{name:"改寫指示"});
  fireEvent.change(note,{target:{value:"請用廣東話"}});
  fireEvent.click(button("調整回覆"));
  fireEvent.change(instructions(),{target:{value:"取消的內容"}});
  fireEvent.keyDown(instructions(),{key:"Escape"});
  expect(button("調整回覆")).toHaveFocus();
  fireEvent.click(button("調整回覆"));
  expect(instructions()).toHaveValue("");
  fireEvent.change(instructions(),{target:{value:"用一句話介紹"}});
  fireEvent.click(button("加入草稿"));
  expect((note as HTMLTextAreaElement).value).toMatch(/^請用廣東話\n.*用一句話介紹/);
  fireEvent.click(button("復原加入"));
  expect(note).toHaveValue("請用廣東話");
  expect(h.chat).not.toHaveBeenCalled();
});

it("shows the active brand and the latest thread on the welcome screen",()=>{
  brandSupport.brands=[{id:"brand-1",revision:1,profile:{...approvedBrand.profile,name:"Island Coffee",memories:["Short lines"]}}];
  h.history=[{id:"thread-9",title:"Weekend café"}];
  render(<StudioWorkspace newBrandId="brand-1"/>);
  expect(screen.getAllByText("Island Coffee").length).toBeGreaterThan(0);
  expect(screen.getByText("1 個記憶")).toBeInTheDocument();
  expect(screen.getAllByText("Weekend café").length).toBeGreaterThan(0);
  expect(screen.getByRole("link",{name:"繼續"})).toHaveAttribute("href","/creator?c=thread-9");
});
it("keeps the latest chat on the welcome while the history is searched",async()=>{
  h.history=[{id:"latest",title:"Weekend café"},{id:"older",title:"Reels plan"}];
  render(<StudioWorkspace/>);
  fireEvent.change(screen.getByRole("searchbox",{name:"搜尋對話"}),{target:{value:"Reels"}});
  await waitFor(()=>expect(h.threadArgs.at(-1)?.[4]).toBe("Reels"),{timeout:1500});
  expect(screen.getByRole("link",{name:"繼續"})).toHaveAttribute("href","/creator?c=latest");
});
it("offers no brand setup when brand profiles are unavailable",()=>{
  brandSupport.available=false;
  render(<StudioWorkspace/>);
  expect(screen.queryByRole("button",{name:"設定你的品牌"})).not.toBeInTheDocument();
});
it("sets up the creator's own unnamed brand instead of adding another",()=>{
  const restoreDialog=mockStudioDialog();
  try {
    render(<StudioWorkspace/>);
    fireEvent.click(screen.getByRole("button",{name:"設定你的品牌"}));
    expect(screen.getByRole("dialog",{name:"設定 · 我的品牌"})).toBeInTheDocument();
  } finally { restoreDialog(); }
});
it("searches all chats through the active brand and retains the query while paging",async()=>{
  h.history=Array.from({length:6},(_,index)=>({id:`thread-${index}`,title:`Chat ${index}`}));
  h.nextPage=1;
  render(<StudioWorkspace/>);
  const search=screen.getByRole("searchbox",{name:"搜尋對話"});
  fireEvent.change(search,{target:{value:"  咖啡  "}});
  await waitFor(()=>expect(h.threadArgs.at(-1)?.[4]).toBe("咖啡"),{timeout:1500});
  expect(h.threadArgs.at(-1)?.[0]).toBe(0);
  fireEvent.click(screen.getByRole("button",{name:"更早的討論"}));
  await waitFor(()=>expect(h.threadArgs.at(-1)?.[0]).toBe(1));
  expect(h.threadArgs.at(-1)?.[4]).toBe("咖啡");
  expect(search).toHaveValue("  咖啡  ");
});

describe("returning to last edited Studio work", () => {
  const scope: StudioDraftScope = { workspace: api.getWorkspaceSlug(), owner: "creator-a", brandId: null };
  const draftKey = () => briefDraftKey(scope.workspace, scope.owner, "thread");

  it("records unsent chat, falls back to a dirty brief when chat clears, and retires accepted drafts", async () => {
    render(<StudioWorkspace threadId="thread"/>);
    const composer = screen.getByRole("textbox", { name: "繼續討論" });
    fireEvent.change(composer, { target: { value: "Keep this thought" } });
    expect(readLastWork(scope)).toMatchObject({ threadId: "thread", pane: "chat", brandId: null });
    fireEvent.change(composer, { target: { value: "" } });
    expect(readLastWork(scope)).toBeNull();

    fireEvent.change(composer, { target: { value: "Keep this thought" } });
    fireEvent.click(screen.getByRole("tab", { name: "簡報與成果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "段落 2" }), { target: { value: "Revised direction" } });
    expect(readLastWork(scope)).toMatchObject({ pane: "brief" });
    fireEvent.click(screen.getByRole("button", { name: "放棄未保存的修改" }));
    fireEvent.click(screen.getByRole("button", { name: "放棄修改" }));
    expect(readLastWork(scope)).toMatchObject({ pane: "chat" });

    fireEvent.click(screen.getByRole("tab", { name: "討論" }));
    h.chat.mockResolvedValue({ persistence: "saved", request_id: "sent-note", conversation_id: "conversation", answer: "Received" });
    fireEvent.click(screen.getByRole("button", { name: "送出" }));
    await waitFor(() => expect(readLastWork(scope)).toBeNull());
    expect(h.chat).toHaveBeenCalledWith(expect.objectContaining({ message: "Keep this thought" }));
  });

  it("offers the older edited chat on return, opens its last pane, and preserves the other draft", () => {
    const view = render(<StudioWorkspace threadId="thread"/>);
    const composer = screen.getByRole("textbox", { name: "繼續討論" });
    fireEvent.change(composer, { target: { value: "Keep my unsent note" } });
    fireEvent.click(screen.getByRole("tab", { name: "簡報與成果" }));
    fireEvent.change(screen.getByRole("textbox", { name: "段落 2" }), { target: { value: "My revised line" } });
    view.unmount();
    h.history = [{ id: "newer-thread", title: "Newer unrelated chat" }, { id: "thread", title: "Tea brief" }];
    const home = render(<StudioWorkspace/>);
    const recent = screen.getByRole("region", { name: "上次編輯的內容" });
    expect(within(recent).getByText("未完成的簡報")).toBeVisible();
    expect(within(recent).getByText("Tea brief")).toBeVisible();
    expect(within(recent).getByRole("link", { name: "繼續編輯簡報" })).toHaveAttribute("href", "/creator?c=thread&resume=brief");
    expect(within(recent).queryByText("Newer unrelated chat")).toBeNull();
    home.unmount();

    render(<StudioWorkspace threadId="thread"/>);
    expect(screen.getByRole("tab", { name: "簡報與成果" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "段落 2" })).toHaveValue("My revised line");
    fireEvent.click(screen.getByRole("tab", { name: "討論" }));
    expect(screen.getByRole("textbox", { name: "繼續討論" })).toHaveValue("Keep my unsent note");
  });

  it("offers Continue chat for an unsent message and clears an invalid pointer on a missing thread", async () => {
    const view = render(<StudioWorkspace threadId="thread"/>);
    fireEvent.change(screen.getByRole("textbox", { name: "繼續討論" }), { target: { value: "Keep this until later" } });
    view.unmount();
    h.history = [{ id: "newer-thread", title: "Newer unrelated chat" }, { id: "thread", title: "Tea brief" }];
    const home = render(<StudioWorkspace/>);
    const recent = screen.getByRole("region", { name: "上次編輯的內容" });
    expect(within(recent).getByText("未送出的訊息")).toBeVisible();
    expect(within(recent).getByRole("link", { name: "繼續對話" })).toHaveAttribute("href", "/creator?c=thread&resume=chat");
    home.unmount();
    h.detail = null;
    h.error = new ApiError(404, "not_found", "gone");
    render(<StudioWorkspace/>);
    await waitFor(() => expect(readLastWork(scope)).toBeNull());
    expect(screen.getByRole("region", { name: "接著上次繼續" })).toBeVisible();
  });

  it("compares a stale draft with the newer saved brief and keeps the draft only as unsaved work", async () => {
    const restoreDialog = mockStudioDialog();
    try {
      writeBriefDraft(draftKey(), 1, [{ id: "local", text: "My older unsaved direction", sourceIds: [] }]);
      rememberLastWork(scope, "thread", "brief");
      render(<StudioWorkspace threadId="thread" resumePane="brief"/>);
      const dialog = screen.getByRole("dialog", { name: "簡報已有較新的保存版本" });
      expect(within(dialog).getByRole("region", { name: "未保存的草稿" })).toHaveTextContent("My older unsaved direction");
      expect(within(dialog).getByRole("region", { name: "最新保存版本" })).toHaveTextContent("Private observation");
      expect(within(dialog).queryByRole("button", { name: "關閉" })).toBeNull();
      expect(readCachedBriefDraft(draftKey())).toMatchObject({ revision: 1, sections: [{ text: "My older unsaved direction" }] });
      expect(readLastWork(scope)).toMatchObject({ pane: "brief" });
      fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
      expect(screen.getByRole("dialog", { name: "簡報已有較新的保存版本" })).toBeVisible();
      expect(readCachedBriefDraft(draftKey())).toMatchObject({ revision: 1 });
      fireEvent.click(within(dialog).getByRole("button", { name: "保留我的草稿" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("textbox", { name: "段落 1" })).toHaveValue("My older unsaved direction");
      expect(screen.getByRole("button", { name: "保存私人簡報" })).toBeEnabled();
      expect(readCachedBriefDraft(draftKey())).toMatchObject({ revision: 2, sections: [{ id: "local" }] });
      expect(readLastWork(scope)).toMatchObject({ pane: "brief" });
      const kept = readCachedBriefDraft(draftKey())!.sections;
      h.mutate.mockResolvedValueOnce({ result: { ...h.detail!.briefs[0], id: "new", version: 2, sections: kept } });
      fireEvent.click(screen.getByRole("button", { name: "保存私人簡報" }));
      await waitFor(() => expect(readLastWork(scope)).toBeNull());
      expect(readCachedBriefDraft(draftKey())).toBeUndefined();
    } finally { restoreDialog(); }
  });

  it("allows choosing the newest saved brief and then offers the still-unsent chat", () => {
    const restoreDialog = mockStudioDialog();
    try {
      writeBriefDraft(draftKey(), 1, [{ id: "local", text: "Abandoned local direction", sourceIds: [] }]);
      const noteKey = composerDraftKey(scope.workspace, scope.owner, "thread");
      sessionStorage.setItem(noteKey, "Keep my unsent note");
      rememberLastWork(scope, "thread", "brief");
      render(<StudioWorkspace threadId="thread" resumePane="brief"/>);
      expect(readCachedBriefDraft(draftKey())).toMatchObject({ revision: 1 });
      fireEvent.click(within(screen.getByRole("dialog", { name: "簡報已有較新的保存版本" }))
        .getByRole("button", { name: "使用最新保存版本" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("textbox", { name: "段落 1" })).toHaveValue("Private observation");
      expect(readCachedBriefDraft(draftKey())).toBeUndefined();
      expect(readLastWork(scope)).toMatchObject({ pane: "chat", threadId: "thread" });
      expect(readComposerDraft(noteKey)).toBe("Keep my unsent note");
    } finally { restoreDialog(); }
  });

  it("hides only draft sections whose source was revoked since the previous visit", async () => {
    h.detail!.sources[0].revoked_at = "2026-12-20T02:00:00Z";
    writeBriefDraft(draftKey(), 2, [
      { id: "revoked-copy", text: "Revoked derived idea", sourceIds: ["private"] },
      { id: "manual", text: "My surviving idea", sourceIds: [] },
    ]);
    rememberLastWork(scope, "thread", "brief");
    render(<StudioWorkspace threadId="thread"/>);
    expect(screen.getByRole("textbox", { name: "段落 1" })).toHaveValue("My surviving idea");
    expect(screen.queryByText("Revoked derived idea")).not.toBeInTheDocument();
    expect(screen.getByText("部分草稿引用了已撤銷或不可用的來源，相關段落已隱藏。")).toBeVisible();
    await waitFor(() => expect(readCachedBriefDraft(draftKey())?.sections).toEqual([{ id: "manual", text: "My surviving idea", sourceIds: [] }]));
    expect(readLastWork(scope)).toMatchObject({ pane: "brief" });
  });

  it("leaves the pointer hidden behind sign-in after a 401 without deleting it", async () => {
    rememberLastWork(scope, "thread", "chat");
    h.detail = null;
    h.error = new ApiError(401, "no_auth", "expired");
    render(<StudioWorkspace/>);
    expect(await screen.findByRole("link", { name: "前往登入" })).toBeVisible();
    expect(readLastWork(scope)).toMatchObject({ threadId: "thread", pane: "chat" });
    expect(screen.queryByText("Private observation")).not.toBeInTheDocument();
  });
});

it("restores an unsaved brief for the current revision and clears it after save",async()=>{
  const key=briefDraftKey(api.getWorkspaceSlug(),"creator-a","thread");
  writeBriefDraft(key,2,[{id:"private-section",text:"Restored text",sourceIds:["private"]}]);
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  expect(screen.getByText("已還原上次未保存的簡報草稿。準備好就保存。")).toBeVisible();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Restored text");
  h.mutate.mockResolvedValueOnce({result:{...h.detail!.briefs[0],id:"saved",version:2,sections:[{id:"private-section",text:"Restored text",sourceIds:["private"]}]}});
  fireEvent.click(screen.getByRole("button",{name:"保存私人簡報"}));
  await waitFor(()=>expect(sessionStorage.getItem(key)).toBeNull());
});

it("ignores a stored brief that was drafted against a stale revision",()=>{
  const key=briefDraftKey(api.getWorkspaceSlug(),"creator-a","thread");
  writeBriefDraft(key,1,[{id:"private-section",text:"Stale text",sourceIds:[]}]);
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  expect(screen.queryByText("已還原上次未保存的簡報草稿。準備好就保存。")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Private observation");
});

it("discards unsaved brief edits, clears the cache, and restores them on undo without saving",async()=>{
  const key=briefDraftKey(api.getWorkspaceSlug(),"creator-a","thread");
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Changed text"}});
  await waitFor(()=>expect(sessionStorage.getItem(key)).toContain("Changed text"));
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  expect(screen.getByRole("alert")).toHaveTextContent("放棄所有未保存的修改");
  fireEvent.click(screen.getByRole("button",{name:"繼續編輯"}));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Changed text");
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  fireEvent.click(screen.getByRole("button",{name:"放棄修改"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Private observation");
  expect(screen.getByText("已放棄未保存的修改，回到上次保存的版本。")).toBeVisible();
  await waitFor(()=>expect(sessionStorage.getItem(key)).toBeNull());
  const undo=screen.getByRole("button",{name:"復原放棄"});
  expect(undo).toHaveFocus();
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(screen.getByRole("button",{name:"復原放棄"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Changed text");
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveFocus();
  expect(screen.getByText("已復原未保存的修改，尚未保存。")).toBeVisible();
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();
  await waitFor(()=>expect(sessionStorage.getItem(key)).toContain("Changed text"));
  expect(h.mutate).not.toHaveBeenCalled();
});

it("restores discarded order, identities, source links, and copied provenance without restoring consent",async()=>{
  render(<StudioWorkspace threadId="thread"/>);
  const button=(name:string)=>screen.getByRole("button",{name});
  const field=(position:number)=>screen.getByRole("textbox",{name:"段落 "+position});
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(button("複製簡報 v1 成新草稿"));
  const firstId=field(1).id, secondId=field(2).id;
  fireEvent.change(field(1),{target:{value:"Edited copy"}});
  fireEvent.click(button("上移段落 2"));
  expect(field(2).id).toBe(firstId);
  fireEvent.click(button("加入自己的構思"));
  fireEvent.change(field(3),{target:{value:"New conclusion"}});
  const thirdId=field(3).id;
  expect(screen.getByText("由 v1 複製 · 未保存 · 私人")).toBeVisible();
  await waitFor(()=>expect(sessionStorage.getItem(briefDraftKey(api.getWorkspaceSlug(),"creator-a","thread"))).toContain("New conclusion"));
  fireEvent.click(button("放棄未保存的修改"));
  fireEvent.click(button("放棄修改"));
  expect(field(1).id).toBe("brief-private-section");
  expect(field(1)).toHaveValue("Private observation");
  expect(button("復原放棄")).toHaveFocus();
  fireEvent.click(button("復原放棄"));
  expect(field(1).id).toBe(secondId);
  expect(field(2).id).toBe(firstId);
  expect(field(3).id).toBe(thirdId);
  expect(field(1)).toHaveValue("My own idea");
  expect(field(2)).toHaveValue("Edited copy");
  expect(field(2).closest(".s-brief-section")).toHaveTextContent("Private note");
  expect(field(3)).toHaveValue("New conclusion");
  expect(field(1)).toHaveFocus();
  expect(screen.getByText("由 v1 複製 · 未保存 · 私人")).toBeVisible();
  expect(screen.getByRole("checkbox",{name:/段落 2/})).not.toBeChecked();
  expect(screen.getByRole("checkbox",{name:/我已檢查所選內容/})).not.toBeChecked();
  expect(button("存入原任務草稿")).toBeDisabled();
  await waitFor(()=>expect(sessionStorage.getItem(briefDraftKey(api.getWorkspaceSlug(),"creator-a","thread"))).toContain("Edited copy"));
  expect(h.mutate).not.toHaveBeenCalled();
});

it.each(["revoked","missing"] as const)("clears undo discard permanently when a referenced source becomes %s",async kind=>{
  const view=render(<StudioWorkspace threadId="thread"/>);
  const sources=h.detail!.sources.map(source=>({...source}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Changed text"}});
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  fireEvent.click(screen.getByRole("button",{name:"放棄修改"}));
  expect(screen.getByRole("button",{name:"復原放棄"})).toBeVisible();
  if(kind==="revoked") h.detail!.sources[0].revoked_at="2026-12-17";
  else h.detail!.sources=[];
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();
  h.detail!.sources=sources;
  view.rerender(<StudioWorkspace threadId="thread"/>);
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();
});

it("clears undo discard after a newer edit or once a revised thread is acknowledged",()=>{
  const view=render(<StudioWorkspace threadId="thread"/>);
  const field=()=>screen.getByRole("textbox",{name:"段落 1"});
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(field(),{target:{value:"Changed text"}});
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  fireEvent.click(screen.getByRole("button",{name:"放棄修改"}));
  expect(screen.getByRole("button",{name:"復原放棄"})).toBeVisible();
  fireEvent.change(field(),{target:{value:"Newer edit"}});
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();
  fireEvent.change(field(),{target:{value:"Private observation"}});
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();

  fireEvent.change(field(),{target:{value:"Another edit"}});
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  fireEvent.click(screen.getByRole("button",{name:"放棄修改"}));
  expect(screen.getByRole("button",{name:"復原放棄"})).toBeVisible();
  h.detail!.thread.revision=3;
  view.rerender(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:"已核對最新版本"}));
  expect(screen.queryByRole("button",{name:"復原放棄"})).toBeNull();
});

it("focuses undo after discarding from preview, then returns to editing and focuses the restored section",()=>{
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Changed text"}});
  fireEvent.click(screen.getByRole("button",{name:"預覽簡報"}));
  expect(screen.queryByRole("textbox",{name:"段落 1"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"放棄未保存的修改"}));
  fireEvent.click(screen.getByRole("button",{name:"放棄修改"}));
  const undo=screen.getByRole("button",{name:"復原放棄"});
  expect(undo).toHaveFocus();
  expect(screen.queryByRole("textbox",{name:"段落 1"})).toBeNull();
  fireEvent.click(undo);
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Changed text");
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveFocus();
  expect(screen.getByRole("button",{name:"預覽簡報"})).toBeVisible();
  expect(h.mutate).not.toHaveBeenCalled();
});

it("shows a live character count for each brief section",()=>{
  prepare();
  expect(screen.getByText("19 / 3000")).toBeInTheDocument();
  expect(screen.getByText("11 / 3000")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Changed"}});
  expect(screen.getByText("7 / 3000")).toBeInTheDocument();
  expect(screen.queryByText("19 / 3000")).not.toBeInTheDocument();
});

it("renames the thread from the latest substantive turn",async()=>{
  h.detail={...h.detail!,messages:[
    {id:"m1",role:"user",content:"Plan my café launch",created_at:"2026-12-14"},
    {id:"m2",role:"assistant",content:"Sure.",created_at:"2026-12-14"},
    {id:"m3",role:"user",content:"Write a 30-second reel script for the launch",created_at:"2026-12-14"},
  ]};
  h.title.mockResolvedValueOnce({id:"thread",title:"Write a 30-second reel script for the launch"});
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("button",{name:"依對話重新命名"}));
  await waitFor(()=>expect(h.title).toHaveBeenCalledWith({id:"thread",title:"Write a 30-second reel script for the launch"}));
});
describe("manual chat title editing",()=>{
  let restoreDialog:()=>void;
  beforeEach(()=>{restoreDialog=mockStudioDialog();});
  afterEach(()=>{cleanup();restoreDialog();});
  it("saves a trimmed title while keeping the same thread, draft and focus",async()=>{
    h.title.mockResolvedValue({id:"thread",title:"Weekend café"});
    render(<StudioWorkspace threadId="thread"/>);
    const draft=screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"Keep this draft"}});
    const trigger=screen.getByRole("button",{name:"重新命名對話：Tea brief"});
    fireEvent.click(trigger);
    const dialog=within(screen.getByRole("dialog",{name:"重新命名對話"}));
    const input=dialog.getByRole("textbox",{name:"對話標題"});
    expect(input).toHaveValue("Tea brief");
    await waitFor(()=>expect(input).toHaveFocus());
    fireEvent.change(input,{target:{value:"  週末咖啡店  "}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    await waitFor(()=>expect(h.title).toHaveBeenCalledWith({id:"thread",title:"週末咖啡店"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(()=>expect(trigger).toHaveFocus());
    expect(draft).toHaveValue("Keep this draft");
    expect(screen.getByRole("heading",{level:1})).toHaveTextContent("Tea brief");
  });
  it("rejects empty, overlength and control-character titles and allows cancellation",async()=>{
    render(<StudioWorkspace threadId="thread"/>);
    const trigger=screen.getByRole("button",{name:"重新命名對話：Tea brief"});
    fireEvent.click(trigger);
    const dialog=within(screen.getByRole("dialog",{name:"重新命名對話"}));
    const input=dialog.getByRole("textbox",{name:"對話標題"});
    fireEvent.change(input,{target:{value:"   "}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    expect(dialog.getByRole("alert")).toHaveTextContent("請輸入對話標題。");
    expect(input).toHaveAttribute("aria-invalid","true");
    fireEvent.change(input,{target:{value:"🎬".repeat(73)}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    expect(dialog.getByRole("alert")).toHaveTextContent("標題最多可有 72 個字元。");
    fireEvent.change(input,{target:{value:"Bad\u0001title"}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    expect(dialog.getByRole("alert")).toHaveTextContent("標題不可包含控制字元。");
    fireEvent.change(input,{target:{value:"Unused title"}});
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button",{name:"取消"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(()=>expect(trigger).toHaveFocus());
    expect(h.title).not.toHaveBeenCalled();
    expect(screen.getByRole("heading",{level:1})).toHaveTextContent("Tea brief");
  });
  it("prevents duplicate saves and keeps the edited title after a failure for retry",async()=>{
    let rejectFirst:(reason?:unknown)=>void=()=>undefined;
    h.title.mockImplementationOnce(()=>new Promise((_,reject)=>{rejectFirst=reject;}))
      .mockResolvedValueOnce({id:"thread",title:"Fresh title"});
    render(<StudioWorkspace threadId="thread"/>);
    fireEvent.click(screen.getByRole("button",{name:"重新命名對話：Tea brief"}));
    const dialog=within(screen.getByRole("dialog",{name:"重新命名對話"}));
    const input=dialog.getByRole("textbox",{name:"對話標題"});
    fireEvent.change(input,{target:{value:"Fresh title"}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    await waitFor(()=>expect(h.title).toHaveBeenCalledTimes(1));
    expect(input).toBeDisabled();
    expect(dialog.getByRole("button",{name:"儲存中…"})).toBeDisabled();
    expect(dialog.getByRole("button",{name:"取消"})).toBeDisabled();
    expect(dialog.getByRole("button",{name:"關閉"})).toBeDisabled();
    fireEvent.click(dialog.getByRole("button",{name:"儲存中…"}));
    expect(h.title).toHaveBeenCalledTimes(1);
    rejectFirst(new ApiError(503,"busy","offline"));
    await waitFor(()=>expect(dialog.getByRole("alert")).toHaveTextContent("未能儲存新標題，原標題仍保留。"));
    expect(input).toHaveValue("Fresh title");
    expect(input).toBeEnabled();
    await waitFor(()=>expect(input).toHaveFocus());
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(h.title).toHaveBeenCalledTimes(2);
    expect(h.title).toHaveBeenLastCalledWith({id:"thread",title:"Fresh title"});
  });
  it("requires login when a manual title save returns 401",async()=>{
    h.title.mockRejectedValue(new ApiError(401,"no_auth","PRIVATE_TITLE_ERROR"));
    render(<StudioWorkspace threadId="thread"/>);
    fireEvent.click(screen.getByRole("button",{name:"重新命名對話：Tea brief"}));
    const dialog=within(screen.getByRole("dialog",{name:"重新命名對話"}));
    fireEvent.change(dialog.getByRole("textbox",{name:"對話標題"}),{target:{value:"Private title"}});
    fireEvent.click(dialog.getByRole("button",{name:"儲存標題"}));
    await screen.findByRole("link",{name:"前往登入"});
    expect(h.title).toHaveBeenCalledTimes(1);
    expect(document.body).not.toHaveTextContent("PRIVATE_TITLE_ERROR");
  });
});

it("copies the whole brief and a single section to the clipboard",async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
  prepare();
  fireEvent.click(screen.getByRole("button",{name:"複製整份簡報"}));
  await waitFor(()=>expect(writeText).toHaveBeenCalledWith("Private observation\n\nMy own idea"));
  fireEvent.click(screen.getByRole("button",{name:"複製段落 1 文字"}));
  await waitFor(()=>expect(writeText).toHaveBeenLastCalledWith("Private observation"));
});

it("keeps readable reply passages in private tab-local notes and inserts an edited note",async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
  h.detail={...h.detail!,messages:[
    {id:"a-note",role:"assistant",content:"**保留這一句** 與下一句。",created_at:"2026-12-16"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  const keep=screen.getByRole("button",{name:"保留為筆記"});
  fireEvent.click(keep);
  expect(await screen.findByText("已加入對話筆記。")).toBeVisible();
  fireEvent.click(keep);
  expect(await screen.findByText("這段內容已在對話筆記中。")).toBeVisible();
  const key=chatNotesKey(api.getWorkspaceSlug(),"creator-a","thread");
  expect(readChatNotes(key)).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab",{name:"筆記"}));
  const note=screen.getByRole("textbox",{name:"筆記 1"});
  expect(note).toHaveValue("保留這一句 與下一句。");
  fireEvent.change(note,{target:{value:"調整後的句子。"}});
  await waitFor(()=>expect(readChatNotes(key)).toEqual([expect.objectContaining({text:"調整後的句子。"})]));
  fireEvent.click(screen.getByRole("button",{name:"加入對話"}));
  expect(screen.getByRole("tab",{name:"討論"})).toHaveAttribute("aria-selected","true");
  expect(screen.getByRole("textbox",{name:"繼續討論"})).toHaveValue("調整後的句子。");
  expect(screen.getByRole("button",{name:"復原加入"})).toBeVisible();

  fireEvent.click(screen.getByRole("tab",{name:"筆記"}));
  fireEvent.click(screen.getByRole("button",{name:"移除"}));
  expect(await screen.findByText("已移除一則筆記。")).toBeVisible();
  expect(screen.queryByRole("textbox",{name:"筆記 1"})).not.toBeInTheDocument();
  expect(readChatNotes(key)).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"復原"}));
  expect(await screen.findByRole("textbox",{name:"筆記 1"})).toHaveValue("調整後的句子。");
  expect(h.chat).not.toHaveBeenCalled();
  expect(h.mutate).not.toHaveBeenCalled();
});

it("keeps only the highlighted passage from a formatted assistant reply",async()=>{
  h.detail={...h.detail!,messages:[
    {id:"a-passage",role:"assistant",content:"**只保留這段** 不包括其他內容。",created_at:"2026-12-16"},
  ]};
  render(<StudioWorkspace threadId="thread"/>);
  const passage=screen.getByText("只保留這段",{selector:"strong"});
  const range=document.createRange();
  range.selectNodeContents(passage);
  const selection=window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  const keep=screen.getByRole("button",{name:"保留為筆記"});
  fireEvent.mouseDown(keep);
  fireEvent.click(keep);
  fireEvent.click(screen.getByRole("tab",{name:"筆記"}));
  expect(screen.getByRole("textbox",{name:"筆記 1"})).toHaveValue("只保留這段");
  selection.removeAllRanges();
});

it("opens the fixture Memory Hub from chat without losing the unsent note", async()=>{
  const restore=mockStudioDialog();
  const review=createReviewClient();
  h.detail={...h.detail!,messages:[
    {id:"u-hub",role:"user",content:"Plan my café launch",created_at:"2026-12-15"},
    {id:"a-hub",role:"assistant",content:"Here are three directions.",created_at:"2026-12-15"},
  ]};
  try {
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    const trigger=await screen.findByRole("button",{name:"品牌記憶 · 3"});
    const draft=screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"Keep this chat note"}});
    fireEvent.click(trigger);
    const dialog=await screen.findByRole("dialog",{name:"品牌記憶"});
    expect(within(dialog).getByText("Use short, warm Cantonese sentences in captions.")).toBeVisible();
    expect(within(dialog).getByText("3 則使用中 · 1 則已暫停")).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button",{name:"關閉"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(()=>expect(trigger).toHaveFocus());
    expect(draft).toHaveValue("Keep this chat note");
  } finally { restore(); }
});

it("confirms a memory suggestion in place without opening settings", async()=>{
  const restore=mockStudioDialog();
  const review=createReviewClient();
  brandSupport.brands=[{
    id:null,revision:1,
    profile:{...approvedBrand.profile,name:"Island Coffee",memoryEnabled:true,memories:[]},
  }];
  h.detail={...h.detail!,messages:[
    {id:"u-memory",role:"user",content:"Remember that I prefer short Cantonese captions.",created_at:"2026-12-15"},
    {id:"a-memory",role:"assistant",content:"Got it.",created_at:"2026-12-15"},
  ]};
  try {
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    const remember=await screen.findByRole("button",{name:"記住這個偏好"});
    fireEvent.click(remember);
    const field=screen.getByRole("textbox",{name:"記憶內容"});
    expect(field).toHaveValue("I prefer short Cantonese captions");
    expect(screen.getByRole("combobox",{name:"分類"})).toHaveValue("voice");
    fireEvent.change(field,{target:{value:"Use short, friendly Cantonese captions."}});
    fireEvent.click(screen.getByRole("button",{name:"儲存記憶"}));
    expect(await screen.findByText("已加入品牌記憶。")).toBeVisible();
    expect(screen.getByRole("button",{name:"品牌記憶 · 4"})).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"查看記憶"}));
    const dialog=await screen.findByRole("dialog",{name:"品牌記憶"});
    expect(within(dialog).getByText("Use short, friendly Cantonese captions.")).toBeVisible();
    expect(within(dialog).getAllByText(/對話建議/).length).toBeGreaterThanOrEqual(2);
  } finally { cleanup(); restore(); }
});

it("opens the fixture Memory Hub from the settings memory tab", async()=>{
  const restore=mockStudioDialog();
  const review=createReviewClient();
  h.detail={...h.detail!,messages:[
    {id:"u-hub",role:"user",content:"Plan my café launch",created_at:"2026-12-15"},
    {id:"a-hub",role:"assistant",content:"Here are three directions.",created_at:"2026-12-15"},
  ]};
  try {
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    await screen.findByRole("button",{name:"品牌記憶 · 3"});
    fireEvent.click(screen.getAllByRole("button",{name:"設定 · 我的品牌"})[0]);
    const settings=await screen.findByRole("dialog",{name:"設定 · 我的品牌"});
    fireEvent.click(within(settings).getByRole("button",{name:"記憶"}));
    expect(within(settings).getByText(/3 則使用中的記憶/)).toBeVisible();
    expect(within(settings).queryByRole("button",{name:"新增偏好"})).not.toBeInTheDocument();
    fireEvent.click(within(settings).getByRole("button",{name:"開啟品牌記憶"}));
    const hub=await screen.findByRole("dialog",{name:"品牌記憶"});
    expect(within(hub).getByText("Use short, warm Cantonese sentences in captions.")).toBeVisible();
  } finally { cleanup(); restore(); }
});

it("previews current brief text and sources before returning to the unsaved edit",()=>{
  prepare();
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Opening line\n\nSecond line"}});
  const previewButton=screen.getByRole("button",{name:"預覽簡報"});
  previewButton.focus();
  fireEvent.click(previewButton);
  const preview=screen.getByRole("article",{name:"簡報預覽"});
  expect(within(preview).getByRole("heading",{name:"段落 1"})).toBeVisible();
  expect(preview.querySelector(".cs-brief-preview-text")?.textContent).toBe("Opening line\n\nSecond line");
  expect(within(preview).getByText("Private note")).toBeVisible();
  expect(screen.queryByRole("textbox",{name:"段落 1"})).not.toBeInTheDocument();
  expect(screen.getByText("未保存 · 私人")).toBeVisible();
  const editButton=screen.getByRole("button",{name:"編輯簡報"});
  expect(editButton).toBe(previewButton);
  expect(editButton).toHaveFocus();
  fireEvent.click(editButton);
  expect(previewButton).toHaveFocus();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Opening line\n\nSecond line");
});

it("returns from an empty preview to the brief editor with focus",()=>{
  h.detail={...h.detail!,briefs:[]};
  render(<StudioWorkspace threadId="thread"/>);
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(screen.getByRole("button",{name:"預覽簡報"}));
  const preview=screen.getByRole("article",{name:"簡報預覽"});
  expect(within(preview).getByText("還沒有可預覽的段落。")).toBeVisible();
  fireEvent.click(within(preview).getByRole("button",{name:"開始編輯"}));
  expect(screen.getByRole("button",{name:"建立拍攝範本"})).toHaveFocus();
});

it("groups brief checks and focuses the first affected section",()=>{
  const base=h.detail!;
  h.detail={...base,
    sources:[
      {...base.sources[0],id:"revoked",title:"Revoked note",revoked_at:"2026-12-15T01:00:00Z"},
      {...base.sources[0],id:"private-source",title:"Private note",shareable:false},
    ],
    briefs:[{...base.briefs[0],sections:[
      {id:"empty",text:"   ",sourceIds:[]},
      {id:"revoked-section",text:"From revoked source",sourceIds:["revoked"]},
      {id:"private-section",text:"From private source",sourceIds:["private-source"]},
    ]}],
  };
  prepare();
  const coach=screen.getByRole("region",{name:"簡報檢查"});
  expect(within(coach).getByText("3 項要檢視")).toBeVisible();
  expect(within(coach).getByText("段落 1 尚未填寫。")).toBeVisible();
  expect(within(coach).getByText("段落 2 的來源已撤銷或不可用。")).toBeVisible();
  expect(within(coach).getByText("段落 3 使用只限私人使用的來源，不能轉存到任務。")).toBeVisible();
  fireEvent.click(within(coach).getByRole("button",{name:"檢視段落 1"}));
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveFocus();
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Completed section"}});
  expect(within(coach).queryByText("段落 1 尚未填寫。")).not.toBeInTheDocument();
  expect(within(coach).getByText("2 項要檢視")).toBeVisible();
});

it("keeps brief checks visible in preview and opens the affected section",()=>{
  prepare();
  fireEvent.click(screen.getByRole("button",{name:"預覽簡報"}));
  expect(screen.getByRole("article",{name:"簡報預覽"})).toBeVisible();
  const coach=screen.getByRole("region",{name:"簡報檢查"});
  expect(within(coach).getByText("段落 1 使用只限私人使用的來源，不能轉存到任務。")).toBeVisible();
  fireEvent.click(within(coach).getByRole("button",{name:"檢視段落 1"}));
  expect(screen.queryByRole("article",{name:"簡報預覽"})).not.toBeInTheDocument();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveFocus();
  expect(screen.getByRole("textbox",{name:"段落 1"})).toHaveValue("Private observation");
});

it("marks a complete draft as ready without implying a factual review",()=>{
  const base=h.detail!;
  h.detail={...base,briefs:[{...base.briefs[0],sections:[
    {...base.briefs[0].sections[0],sourceIds:[]},
    base.briefs[0].sections[1],
  ]}]};
  prepare();
  const coach=screen.getByRole("region",{name:"簡報檢查"});
  expect(within(coach).getByRole("status")).toHaveTextContent("所有段落已有內容。");
  fireEvent.change(screen.getByRole("textbox",{name:"段落 1"}),{target:{value:"Updated opening"}});
  expect(within(coach).getByRole("status")).toHaveTextContent("所有段落已有內容，可以保存私人簡報。");
});

async function mountReviewThread() {
  const review=createReviewClient();
  const created=await review.request<{result:{id:string;conversation_id:string}}>("/studio/commands",{
    method:"POST",body:JSON.stringify({action:"create_thread",payload:{brandId:null,topic:"creation",title:"Coffee launch",initialPrompt:"Coffee launch"}}),
  });
  h.detail=await review.request<StudioDetail>("/studio/threads/"+created.result.id);
  return {review,threadId:created.result.id};
}

it("previews a multi-skill plan before running only the selected steps with an instruction",async()=>{
  h.invalidate.mockClear();
  const {review,threadId}=await mountReviewThread();
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const draft=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(draft,{target:{value:"Check my open missions, review current content trends, and draft a caption for the best fit."}});
  fireEvent.keyDown(draft,{key:"Enter"});
  expect(await screen.findByRole("heading",{name:"建議計劃"})).toBeVisible();
  expect(draft).toHaveValue("Check my open missions, review current content trends, and draft a caption for the best fit.");
  expect(h.invalidate).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox",{name:"查看你的公開任務"})).toBeChecked();
  expect(screen.getByRole("checkbox",{name:"查看目前內容趨勢"})).toBeChecked();
  expect(screen.getByRole("checkbox",{name:"草擬文案方向"})).toBeChecked();
  fireEvent.click(screen.getByRole("checkbox",{name:"查看目前內容趨勢"}));
  fireEvent.click(screen.getByRole("button",{name:"加入指示"}));
  fireEvent.change(screen.getByRole("textbox",{name:"補充指示（可省略）"}),{target:{value:"保持親切簡短。"}});
  fireEvent.click(screen.getByRole("button",{name:"執行 2 個步驟"}));
  expect(await screen.findByRole("heading",{name:"計劃完成"},{timeout:3000})).toBeVisible();
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledWith({queryKey:[threadId]}));
  expect(draft).toHaveValue("");
  expect(screen.getByText("2 / 2 步完成")).toBeVisible();
  const stored=await review.request<StudioDetail>("/studio/threads/"+threadId);
  expect(stored.messages.at(-1)).toMatchObject({role:"assistant"});
  expect(stored.messages.at(-1)?.content).toContain("已套用你的指示：保持親切簡短。");
  expect(stored.messages.at(-1)?.content).not.toContain("內容趨勢");
});

it("guides a fresh signed plan for unavailable work while keeping the completed answer and draft",async()=>{
  h.invalidate.mockClear();
  const {review,threadId}=await mountReviewThread();
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const draft=screen.getByRole("textbox",{name:"繼續討論"});
  const request="請檢查我的公開任務、查看目前內容趨勢，再幫我草擬文案方向。";
  fireEvent.change(draft,{target:{value:request}});
  fireEvent.keyDown(draft,{key:"Enter"});
  const preview=await screen.findByRole("heading",{name:"建議計劃"});
  await waitFor(()=>expect(preview).toHaveFocus());
  fireEvent.click(screen.getByRole("button",{name:"加入指示"}));
  const instruction=screen.getByRole("textbox",{name:"補充指示（可省略）"});
  await waitFor(()=>expect(instruction).toHaveFocus());
  fireEvent.change(instruction,{target:{value:"保持親切簡短。"}});
  fireEvent.click(screen.getByRole("button",{name:"執行 3 個步驟"}));
  expect(await screen.findByRole("heading",{name:"計劃完成"},{timeout:3000})).toBeVisible();
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledWith({queryKey:[threadId]}));
  expect(draft).toHaveValue("");
  const firstStored=await review.request<StudioDetail>("/studio/threads/"+threadId);
  expect(firstStored.messages).toHaveLength(2);
  expect(firstStored.messages.at(-1)?.content).toContain("已套用你的指示：保持親切簡短。");
  const reviewWork=screen.getByRole("button",{name:"檢視餘下步驟"});
  expect(reviewWork).toBeEnabled();

  fireEvent.change(draft,{target:{value:"下一個想法"}});
  fireEvent.click(reviewWork);
  expect(await screen.findByText("請先送出或清空目前草稿，再檢視上一個計劃的餘下步驟。")).toBeVisible();
  expect(draft).toHaveValue("下一個想法");
  expect(screen.getByRole("heading",{name:"計劃完成"})).toBeVisible();
  expect((await review.request<StudioDetail>("/studio/threads/"+threadId)).messages).toHaveLength(2);

  fireEvent.change(draft,{target:{value:""}});
  fireEvent.click(screen.getByRole("button",{name:"檢視餘下步驟"}));
  const continued=await screen.findByRole("heading",{name:"建議計劃"});
  await waitFor(()=>expect(continued).toHaveFocus());
  expect(draft).toHaveValue(request);
  expect(screen.queryByRole("checkbox",{name:"查看你的公開任務"})).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox",{name:"查看目前內容趨勢"})).toBeChecked();
  expect(screen.getByRole("checkbox",{name:"更新創作方向"})).toBeChecked();
  expect(screen.getByRole("textbox",{name:"補充指示（可省略）"})).toHaveValue("保持親切簡短。");

  fireEvent.click(screen.getByRole("button",{name:"取消"}));
  expect(await screen.findByRole("heading",{name:"計劃完成"})).toBeVisible();
  expect(draft).toHaveValue("");
  expect((await review.request<StudioDetail>("/studio/threads/"+threadId)).messages).toHaveLength(2);

  fireEvent.click(screen.getByRole("button",{name:"檢視餘下步驟"}));
  await screen.findByRole("heading",{name:"建議計劃"});
  fireEvent.click(screen.getByRole("button",{name:"執行 2 個步驟"}));
  expect(await screen.findByRole("heading",{name:"計劃完成"},{timeout:3000})).toBeVisible();
  expect(screen.queryByRole("button",{name:"檢視餘下步驟"})).not.toBeInTheDocument();
  expect(draft).toHaveValue("");
  const finalStored=await review.request<StudioDetail>("/studio/threads/"+threadId);
  expect(finalStored.messages).toHaveLength(4);
  expect(finalStored.messages.at(-1)?.content).toContain("這次跟進已成功查看連接的內容趨勢");
});

it("reopens a saved receipt and recovers its remaining lookup work in the same thread",async()=>{
  h.invalidate.mockClear();
  const {review,threadId}=await mountReviewThread();
  const request="請檢查我的公開任務、查看目前內容趨勢，再幫我草擬文案方向。";
  const first=render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const firstDraft=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(firstDraft,{target:{value:request}});
  fireEvent.keyDown(firstDraft,{key:"Enter"});
  expect(await screen.findByRole("heading",{name:"建議計劃"})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"加入指示"}));
  fireEvent.change(screen.getByRole("textbox",{name:"補充指示（可省略）"}),{target:{value:"保持親切簡短。"}});
  fireEvent.click(screen.getByRole("button",{name:"執行 3 個步驟"}));
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledWith({queryKey:[threadId]}));
  const saved=await review.request<StudioDetail>("/studio/threads/"+threadId);
  expect(saved.messages).toHaveLength(2);
  expect(saved.messages.at(-1)?.plan?.recoveryRef).toMatch(/^[0-9a-f-]{20,}$/i);
  first.unmount();
  sessionStorage.clear();
  h.detail=saved;

  render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const receipt=screen.getByRole("region",{name:"已完成計劃"});
  const reviewWork=within(receipt).getByRole("button",{name:"檢視餘下步驟"});
  fireEvent.click(reviewWork);
  const recovered=await screen.findByRole("heading",{name:"建議計劃"});
  await waitFor(()=>expect(recovered).toHaveFocus());
  const draft=screen.getByRole("textbox",{name:"繼續討論"});
  expect(draft).toHaveValue(request);
  expect(screen.queryByRole("checkbox",{name:"查看你的公開任務"})).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox",{name:"查看目前內容趨勢"})).toBeChecked();
  expect(screen.getByRole("checkbox",{name:"更新創作方向"})).toBeChecked();
  expect(screen.getByRole("textbox",{name:"補充指示（可省略）"})).toHaveValue("保持親切簡短。");
  fireEvent.click(screen.getByRole("button",{name:"執行 2 個步驟"}));

  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledTimes(2));
  const finalStored=await review.request<StudioDetail>("/studio/threads/"+threadId);
  expect(finalStored.messages).toHaveLength(4);
  expect(finalStored.messages.at(-1)?.content).toContain("這次跟進已成功查看連接的內容趨勢");
  expect(finalStored.messages.at(-1)?.content).toContain("已套用你的指示：保持親切簡短。");
  expect(draft).toHaveValue("");
});

it("cancels or replans when the creator edits a pending plan message",async()=>{
  h.invalidate.mockClear();
  const {review,threadId}=await mountReviewThread();
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const draft=screen.getByRole("textbox",{name:"繼續討論"});
  fireEvent.change(draft,{target:{value:"Check my open missions and draft a caption."}});
  fireEvent.keyDown(draft,{key:"Enter"});
  const firstPlan=await screen.findByRole("heading",{name:"建議計劃"});
  expect(firstPlan).toBeVisible();
  await waitFor(()=>expect(firstPlan).toHaveFocus());
  fireEvent.click(screen.getByRole("button",{name:"取消"}));
  expect(screen.queryByRole("heading",{name:"建議計劃"})).not.toBeInTheDocument();
  expect(draft).toHaveValue("Check my open missions and draft a caption.");
  await waitFor(()=>expect(draft).toHaveFocus());

  fireEvent.keyDown(draft,{key:"Enter"});
  const secondPlan=await screen.findByRole("heading",{name:"建議計劃"});
  expect(secondPlan).toBeVisible();
  await waitFor(()=>expect(secondPlan).toHaveFocus());
  fireEvent.change(draft,{target:{value:"Write a caption"}});
  expect(screen.queryByRole("heading",{name:"建議計劃"})).not.toBeInTheDocument();
  fireEvent.keyDown(draft,{key:"Enter"});
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalledWith({queryKey:[threadId]}));
  expect(screen.queryByRole("heading",{name:"建議計劃"})).not.toBeInTheDocument();
});

it("builds an editable shooting brief from the active campaign context without saving",async()=>{
  const review=createReviewClient();
  if(!review.campaign) throw new Error("Missing review campaign client");
  await review.campaign.save({
    requestId:"campaign-brief",
    brandId:null,
    expectedRevision:0,
    draft:{
      title:"Weekend brunch",
      objective:"Bring weekend visitors in",
      audience:"Hong Kong office workers",
      channels:["Instagram"],
      deliverables:["Caption","Shot list"],
      keyFacts:["Opens at 10:00"],
      deadline:"2026-12-20",
    },
  });
  h.detail={...h.detail!,briefs:[]};
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
  await screen.findByRole("button",{name:"活動背景：Weekend brunch"});
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(screen.getByRole("button",{name:"建立拍攝範本"}));
  const field=(position:number)=>screen.getByRole("textbox",{name:"段落 "+position});
  expect(field(1)).toHaveValue(
    "活動方向：Weekend brunch\n目標：Bring weekend visitors in\n受眾：Hong Kong office workers\n"
    + "截止日期：2026-12-20\n先用真實體驗交代觀眾想知道的問題。",
  );
  expect(field(2)).toHaveValue("Private note：Private observation");
  expect((field(3) as HTMLTextAreaElement).value).toMatch(/^Caption\n.*Hong Kong office workers/m);
  expect((field(4) as HTMLTextAreaElement).value).toMatch(/^Shot list\n.*Weekend brunch/m);
  expect(field(5)).toHaveValue("重要資料\n• Opens at 10:00");
  expect(screen.queryByRole("textbox",{name:"段落 6"})).toBeNull();
  fireEvent.change(field(3),{target:{value:"My caption draft"}});
  expect(field(3)).toHaveValue("My caption draft");
  expect((field(4) as HTMLTextAreaElement).value).toMatch(/^Shot list\n/);
  expect(screen.getByText("未保存 · 私人")).toBeVisible();
  expect(h.mutate).not.toHaveBeenCalled();
});

it("links a sent campaign plan request to its reply and updates progress only after confirmation",async()=>{
  const {review,threadId}=await mountReviewThread();
  if(!review.campaign || !review.campaignPlan) throw new Error("Missing review campaign plan clients");
  const seed=await review.request<StudioDetail>("/studio/threads/"+threadId);
  await review.reply({conversation_id:seed.thread.conversation_id,message:"Coffee launch",locale:"zh-HK"});
  h.detail=await review.request<StudioDetail>("/studio/threads/"+threadId);
  await review.campaign.save({
    requestId:"campaign-plan-reply-loop",brandId:null,expectedRevision:0,
    draft:{
      title:"Weekend brunch",objective:"Bring weekend visitors in",audience:"Hong Kong office workers",
      channels:["Instagram","Reels"],deliverables:["Caption","Shot list"],keyFacts:["Opens at 10:00"],deadline:"2026-12-20",
    },
  });
  const view=render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const proposal=await screen.findByRole("region",{name:"活動計劃建議"});
  fireEvent.click(within(proposal).getByRole("button",{name:"檢視計劃"}));
  fireEvent.click(screen.getByRole("button",{name:"確認計劃"}));
  fireEvent.click(screen.getByRole("button",{name:"查看步驟"}));
  fireEvent.click(screen.getByRole("checkbox",{name:"撰寫文案"}));
  fireEvent.click(screen.getByRole("button",{name:"檢視要求"}));
  const editedRequest="請先問我營業時間，再幫我整理拍攝清單。";
  fireEvent.change(screen.getByRole("textbox",{name:"下一步訊息"}),{target:{value:editedRequest}});
  fireEvent.click(screen.getByRole("button",{name:"加入對話"}));
  const draft=screen.getByRole("textbox",{name:"繼續討論"});
  expect(draft).toHaveValue(editedRequest);
  expect(screen.getByText("下一步：建立拍攝清單",{exact:true})).toBeVisible();
  const rewrittenRequest="請先問我營業時間，再用簡單易明的方式整理拍攝清單。";
  fireEvent.change(draft,{target:{value:rewrittenRequest}});
  expect(draft).toHaveValue(rewrittenRequest);
  expect(screen.getByText("下一步：建立拍攝清單",{exact:true})).toBeVisible();
  h.invalidate.mockClear();
  fireEvent.keyDown(draft,{key:"Enter"});
  await waitFor(()=>expect(h.invalidate).toHaveBeenCalled());
  h.detail=await review.request<StudioDetail>("/studio/threads/"+threadId);
  view.rerender(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const prompt=await screen.findByRole("region",{name:"計劃步驟回覆"});
  expect(prompt).toHaveTextContent("完成「建立拍攝清單」？");
  expect(screen.queryByText("下一步：建立拍攝清單",{exact:true})).toBeNull();
  expect(h.detail.messages.at(-2)?.content).toBe(rewrittenRequest);
  expect(h.detail.messages.at(-1)?.content).toContain("拍攝清單");
  expect(screen.getByRole("region",{name:"活動計劃"})).toHaveTextContent("1 / 4 已完成");
  expect(review.campaignPlan.current(threadId)?.steps[1].done).toBe(false);
  fireEvent.click(within(prompt).getByRole("button",{name:"標記為完成"}));
  expect(screen.queryByRole("region",{name:"計劃步驟回覆"})).toBeNull();
  expect(screen.getByRole("region",{name:"活動計劃"})).toHaveTextContent("2 / 4 已完成");
  expect(review.campaignPlan.current(threadId)?.steps[1].done).toBe(true);
  expect(screen.getByRole("group",{name:"下一步建議"})).toHaveTextContent("調整交付內容以配合 Reels");
});

it.each([true, false])("honors a creator's explicit campaign link when reopening the thread (linked=%s)", async linked => {
  const { review, threadId } = await mountReviewThread();
  if (!review.campaign || !review.campaignPlan) throw new Error("Missing campaign clients");
  const seed = await review.request<StudioDetail>("/studio/threads/" + threadId);
  await review.reply({ conversation_id:seed.thread.conversation_id, message:"Coffee launch", locale:"zh-HK" });
  h.detail = await review.request<StudioDetail>("/studio/threads/" + threadId);
  await review.campaign.save({ requestId:"step-reopen", brandId:null, expectedRevision:0,
    draft:{title:"Weekend café",objective:"Welcome students",audience:"Students",channels:["Instagram"],
      deliverables:["Caption"],keyFacts:["Ten seats"],deadline:null} });
  const open = () => render(<StudioReview.Provider value={review}><StudioWorkspace threadId={threadId}/></StudioReview.Provider>);
  const view = open();
  const click = (name:string) => fireEvent.click(screen.getByRole("button",{name}));
  await screen.findByRole("region", { name:"活動計劃建議" });
  click("檢視計劃");
  click("確認計劃");
  click("檢視要求");
  click("加入對話");
  const draft = screen.getByRole("textbox",{name:"繼續討論"});
  if (linked) fireEvent.change(draft, {target:{value:"想寫一段 IG 文案"}});
  else click("移除步驟連結");
  h.invalidate.mockClear();
  fireEvent.keyDown(draft,{key:"Enter"});
  await waitFor(() => expect(h.invalidate).toHaveBeenCalled());
  view.unmount();
  h.detail = await review.request<StudioDetail>("/studio/threads/" + threadId);
  const reopened = open();
  const prompt = () => screen.queryByRole("region",{name:"計劃步驟回覆"});
  if (linked) {
    expect(await screen.findByRole("region",{name:"計劃步驟回覆"})).toHaveTextContent("完成「撰寫文案」？");
    reopened.unmount();
    const plan = review.campaignPlan.current(threadId)!;
    review.campaignPlan.save({ threadId, brandId:null, expectedRevision:plan.revision, reference:plan,
      draft:{steps:plan.steps.map((step,i) => i ? step : {...step,text:"New task"})} });
    open();
  }
  await screen.findByRole("group",{name:"下一步建議"});
  expect(prompt()).toBeNull();
  expect(review.campaignPlan.current(threadId)?.steps[0].done).toBe(false);
});

it("uses a confirmed angle for the first step and a new brief, leaving existing work intact after a campaign change", async () => {
  const review = createReviewClient();
  if (!review.campaign || !review.campaignPlan) throw new Error("Missing campaign clients");
  await review.campaign.save({
    requestId: "campaign-angle", brandId: null, expectedRevision: 0,
    draft: {
      title: "Weekend brunch", objective: "Bring weekend visitors in", audience: "附近大學生",
      channels: ["Instagram"], deliverables: ["Caption"], keyFacts: ["十點開門"], deadline: "2026-12-20",
    },
  });
  h.detail = { ...h.detail!, messages: [], briefs: [] };
  const restore = mockStudioDialog();
  try {
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    await screen.findByRole("region", { name: "活動計劃建議" });
    const draft = screen.getByRole("textbox", { name: "繼續討論" });
    fireEvent.change(draft, { target: { value: "保留我的草稿" } });
    click("檢視計劃");
    click("確認計劃");
    expect(screen.getByRole("group", { name: "下一步建議" })).toHaveTextContent("撰寫文案");
    click("選擇活動角度");
    click(/附近大學生/);
    const angle = "從大學生週末的第一杯咖啡說起";
    fireEvent.change(screen.getByRole("textbox", { name: "活動角度" }), { target: { value: angle } });
    click("使用這個角度");
    expect(draft).toHaveValue("保留我的草稿");
    click("選擇開場句");
    const hooks = screen.getByRole("dialog", { name: "開場句" });
    fireEvent.click(within(hooks).getByRole("button", { name: /十點開門/ }));
    const hook = "先寫十點開門，再談大學生的週末";
    fireEvent.change(screen.getByRole("textbox", { name: "開場句" }), { target: { value: hook } });
    click("使用這句開場");
    expect(draft).toHaveValue("保留我的草稿");
    expect(screen.queryByRole("dialog", { name: "開場句" })).toBeNull();
    click("檢視要求");
    const request = screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement;
    expect(request.value).toContain("撰寫文案");
    expect(request.value).toContain("活動角度：" + angle);
    expect(request.value).toContain("開場：" + hook);
    const combined = "保留我的草稿\n" + request.value;
    click("加入對話");
    expect(draft).toHaveValue(combined);
    expect(review.campaignPlan.current("thread")?.steps[0].done).toBe(false);
    expect(screen.getByText("下一步：撰寫文案", { exact: true })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "簡報與成果" }));
    click("建立拍攝範本");
    const direction = () => (screen.getByRole("textbox", { name: "段落 1" }) as HTMLTextAreaElement).value;
    expect(direction()).toContain("活動角度：" + angle);
    expect(direction()).toContain("開場句：" + hook);
    const original = direction();
    fireEvent.click(screen.getByRole("tab", { name: "討論" }));
    click("編輯創作方向");
    click("修改活動角度");
    click("以附近大學生可能會問的問題開場，再用活動資料解答。");
    click("使用這個角度");
    await waitFor(() => expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull());
    expect(screen.getByRole("button", { name: "選擇開場句" })).toBeVisible();
    click("活動背景：Weekend brunch");
    fireEvent.change(screen.getByRole("textbox", { name: "活動名稱" }), { target: { value: "Weekend tasting" } });
    click("儲存活動背景");
    await screen.findByText(/活動背景已更新，這個計劃/);
    expect(screen.queryByRole("button", { name: "修改活動角度" })).toBeNull();
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    expect(screen.queryByText("下一步：撰寫文案", { exact: true })).toBeNull();
    expect(draft).toHaveValue(combined);
    click("檢視新計劃");
    click("確認計劃");
    click("檢視要求");
    expect((screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement).value).not.toContain(angle);
    expect((screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement).value).not.toContain(hook);
    fireEvent.click(screen.getByRole("tab", { name: "簡報與成果" }));
    expect(direction()).toBe(original);
    expect(h.mutate).not.toHaveBeenCalled();
  } finally { restore(); }
});

it("remembers confirmed angle and hook when returning to the same preview thread", async () => {
  const review = createReviewClient();
  if (!review.campaign || !review.campaignPlan) throw new Error("Missing campaign clients");
  await review.campaign.save({
    requestId: "campaign-direction-memory", brandId: null, expectedRevision: 0,
    draft: {
      title: "Weekend brunch", objective: "Bring weekend visitors in", audience: "附近大學生",
      channels: ["Instagram"], deliverables: ["Caption"], keyFacts: ["十點開門"], deadline: "2026-12-20",
    },
  });
  const base = { ...h.detail!, messages: [], briefs: [] };
  h.detail = base;
  const restore = mockStudioDialog();
  try {
    let view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    await screen.findByRole("region", { name: "活動計劃建議" });
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    click("檢視計劃");
    click("確認計劃");
    click("選擇活動角度");
    click(/附近大學生/);
    const angle = "先問問附近大學生週末最期待甚麼";
    fireEvent.change(screen.getByRole("textbox", { name: "活動角度" }), { target: { value: angle } });
    click("使用這個角度");
    click("選擇開場句");
    click(/十點開門/);
    const hook = "十點開門，先想想週末的第一杯";
    fireEvent.change(screen.getByRole("textbox", { name: "開場句" }), { target: { value: hook } });
    click("使用這句開場");
    expect(review.campaignPlan.currentDirection("thread")).toMatchObject({ angle, hook });
    view.unmount();

    view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    const summary = await screen.findByRole("button", { name: "編輯創作方向" });
    expect(summary).toHaveTextContent(hook);
    expect(summary).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    fireEvent.click(summary);
    expect(screen.getByRole("button", { name: "修改活動角度" })).toHaveTextContent(angle);
    expect(screen.getByRole("button", { name: "修改開場句" })).toHaveTextContent(hook);
    fireEvent.click(screen.getByRole("button", { name: "檢視要求" }));
    const request = screen.getByRole("textbox", { name: "下一步訊息" }) as HTMLTextAreaElement;
    expect(request.value).toContain(`活動角度：${angle}`);
    expect(request.value).toContain(`開場：${hook}`);
    view.unmount();

    h.detail = structuredClone(base);
    view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    fireEvent.click(await screen.findByRole("button", { name: "編輯創作方向" }));
    click("修改開場句");
    click("清除開場句");
    expect(review.campaignPlan.currentDirection("thread")).toMatchObject({ angle, hook: null });
    view.unmount();

    h.detail = structuredClone(base);
    view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    await screen.findByRole("button", { name: "修改活動角度" });
    expect(screen.getByRole("button", { name: "選擇開場句" })).toBeVisible();
    click("修改活動角度");
    click("清除角度");
    expect(review.campaignPlan.currentDirection("thread")).toBeNull();
    view.unmount();

    h.detail = structuredClone(base);
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    await screen.findByRole("button", { name: "活動背景：Weekend brunch" });
    expect(screen.queryByRole("button", { name: "修改活動角度" })).toBeNull();
    expect(screen.getByRole("button", { name: "選擇活動角度" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "修改開場句" })).toBeNull();
    expect(screen.queryByRole("button", { name: "選擇開場句" })).toBeNull();
  } finally { restore(); }
});

it("keeps a confirmed campaign plan in the chat and flags it after the campaign changes",async()=>{
  const review=createReviewClient();
  if(!review.campaign || !review.campaignPlan) throw new Error("Missing review campaign plan client");
  await review.campaign.save({
    requestId:"campaign-plan-brief",
    brandId:null,
    expectedRevision:0,
    draft:{
      title:"Weekend brunch",
      objective:"Bring weekend visitors in",
      audience:"Hong Kong office workers",
      channels:["Instagram","Reels"],
      deliverables:["Caption","Shot list"],
      keyFacts:["Opens at 10:00"],
      deadline:"2026-12-20",
    },
  });
  h.detail={...h.detail!,messages:[],briefs:[]};
  const restore=mockStudioDialog();
  try{
    render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
    const proposal=await screen.findByRole("region",{name:"活動計劃建議"});
    expect(proposal).toHaveTextContent("Weekend brunch · 4 個建議步驟");
    const draft=screen.getByRole("textbox",{name:"繼續討論"});
    fireEvent.change(draft,{target:{value:"Keep my unsent note"}});
    fireEvent.click(within(proposal).getByRole("button",{name:"檢視計劃"}));
    const first=screen.getByRole("textbox",{name:"步驟 1"});
    expect(first).toHaveValue("撰寫文案");
    await waitFor(()=>expect(first).toHaveFocus());
    fireEvent.change(first,{target:{value:"寫一段親切文案"}});
    fireEvent.click(screen.getByRole("button",{name:"確認計劃"}));
    const planRegion=()=>screen.getByRole("region",{name:"活動計劃"});
    await waitFor(()=>expect(within(planRegion()).getByRole("heading",{name:"活動計劃"})).toHaveFocus());
    expect(planRegion()).toHaveTextContent("0 / 4 已完成");
    expect(draft).toHaveValue("Keep my unsent note");
    fireEvent.click(within(planRegion()).getByRole("button",{name:"查看步驟"}));
    fireEvent.click(within(planRegion()).getByRole("checkbox",{name:"寫一段親切文案"}));
    expect(planRegion()).toHaveTextContent("1 / 4 已完成");
    expect(review.campaignPlan.current("thread")?.steps[0]).toMatchObject({text:"寫一段親切文案",done:true});
    const nextSuggestion=within(planRegion()).getByRole("group",{name:"下一步建議"});
    expect(nextSuggestion).toHaveTextContent("建立拍攝清單");
    expect(nextSuggestion).toHaveTextContent("截止日期 2026-12-20");
    fireEvent.click(within(planRegion()).getByRole("button",{name:"檢視要求"}));
    const request=within(planRegion()).getByRole("textbox",{name:"下一步訊息"});
    expect(request).toHaveValue(
      "請協助我完成下一個活動步驟：「建立拍攝清單」。截止日期是 2026-12-20。"
      + "請使用已確認的活動背景，缺少的資料先問我。",
    );
    const editedRequest="請先問我營業時間，再幫我整理拍攝清單。";
    fireEvent.change(request,{target:{value:editedRequest}});
    fireEvent.click(within(planRegion()).getByRole("button",{name:"加入對話"}));
    expect(draft).toHaveValue("Keep my unsent note\n"+editedRequest);
    expect(screen.getByText("下一步：建立拍攝清單",{exact:true})).toBeVisible();
    await waitFor(()=>expect(draft).toHaveFocus());
    expect(screen.getByText("已加入草稿")).toBeVisible();
    expect(screen.queryByRole("group",{name:"下一步建議"})).toBeNull();
    expect(screen.queryByRole("textbox",{name:"下一步訊息"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"復原加入"}));
    expect(draft).toHaveValue("Keep my unsent note");
    expect(screen.queryByText("已加入草稿")).toBeNull();
    expect(screen.queryByText("下一步：建立拍攝清單",{exact:true})).toBeNull();
    expect(within(planRegion()).getByRole("group",{name:"下一步建議"})).toHaveTextContent("建立拍攝清單");

    fireEvent.click(screen.getByRole("button",{name:"活動背景：Weekend brunch"}));
    const dialog=screen.getByRole("dialog",{name:"活動背景"});
    fireEvent.change(within(dialog).getByRole("textbox",{name:"活動名稱"}),{target:{value:"Weekend brunch and tasting"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"儲存活動背景"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(()=>expect(planRegion()).toHaveTextContent("活動背景已更新"));
    expect(planRegion()).toHaveTextContent("1 / 4 已完成");
    expect(draft).toHaveValue("Keep my unsent note");
    fireEvent.click(within(planRegion()).getByRole("button",{name:"檢視新計劃"}));
    expect(screen.getByRole("textbox",{name:"步驟 1"})).toHaveValue("撰寫文案");
    fireEvent.click(screen.getByRole("button",{name:"取消"}));
    expect(planRegion()).toHaveTextContent("活動背景已更新");
    const savedPlan=review.campaignPlan.current("thread");
    expect(savedPlan?.revision).toBe(2);
    expect(savedPlan?.steps).toHaveLength(4);
    expect(savedPlan?.steps[0]).toMatchObject({text:"寫一段親切文案",done:true});
  }finally{
    restore();
  }
});

it("carries the current campaign plan into a new shooting outline and leaves later progress edits to the creator",async()=>{
  const review=createReviewClient();
  if(!review.campaign || !review.campaignPlan) throw new Error("Missing review campaign plan clients");
  await review.campaign.save({
    requestId:"campaign-brief-progress",brandId:null,expectedRevision:0,
    draft:{
      title:"Weekend brunch",objective:"Bring weekend visitors in",audience:"Hong Kong office workers",
      channels:["Instagram","Reels"],deliverables:["Caption","Shot list"],keyFacts:["Opens at 10:00"],deadline:"2026-12-20",
    },
  });
  h.detail={...h.detail!,messages:[],briefs:[]};
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
  const proposal=await screen.findByRole("region",{name:"活動計劃建議"});
  fireEvent.click(within(proposal).getByRole("button",{name:"檢視計劃"}));
  fireEvent.click(screen.getByRole("button",{name:"確認計劃"}));
  fireEvent.click(screen.getByRole("button",{name:"查看步驟"}));
  fireEvent.click(screen.getByRole("checkbox",{name:"撰寫文案"}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  fireEvent.click(screen.getByRole("button",{name:"建立拍攝範本"}));
  const field=(position:number)=>screen.getByRole("textbox",{name:"段落 "+position});
  const snapshot="活動計劃\n✓ 已完成：撰寫文案\n→ 下一步：建立拍攝清單\n○ 未完成：調整交付內容以配合 Reels\n○ 未完成：分享前核對重要資料與截止日期";
  expect((field(3) as HTMLTextAreaElement).value).toMatch(/^Caption\n/);
  expect((field(4) as HTMLTextAreaElement).value).toMatch(/^Shot list\n/);
  expect(field(5)).toHaveValue("重要資料\n• Opens at 10:00");
  expect(field(6)).toHaveValue(snapshot);
  expect(screen.queryByRole("textbox",{name:"段落 7"})).toBeNull();
  expect(screen.getByText("未保存 · 私人")).toBeVisible();
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab",{name:"討論"}));
  fireEvent.click(screen.getByRole("checkbox",{name:"建立拍攝清單"}));
  fireEvent.click(screen.getByRole("tab",{name:"簡報與成果"}));
  expect(field(6)).toHaveValue(snapshot);
  fireEvent.change(field(6),{target:{value:"自訂活動計劃\n保留我的下一步"}});
  expect(field(6)).toHaveValue("自訂活動計劃\n保留我的下一步");
  expect(screen.getByText("未保存 · 私人")).toBeVisible();
  expect(h.mutate).not.toHaveBeenCalled();
});
it("keeps an active growth experiment actionable inside the same chat thread", async () => {
  const review = createReviewClient();
  if (!review.growthExperiment || !review.memory) throw new Error("Missing review growth or memory client");
  const overview = createSampleGrowthOverview();
  const suggestion = suggestGrowthExperiments(overview, "zh-HK")[0];
  await review.growthExperiment.confirm({
    brandId: null, requestId: "thread-experiment",
    draft: {
      goal: suggestion.goal, title: suggestion.title, action: suggestion.action, measure: suggestion.measure,
      baseline: suggestion.baseline, checkGuidance: suggestion.checkGuidance,
    },
  });
  h.growth = { data: overview, isError: false, isPending: false, isFetching: false, refetch: vi.fn() };
  render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
  const threadComposer = screen.getByRole("textbox", { name: "繼續討論" });
  fireEvent.change(threadComposer, { target: { value: "保留跟進筆記" } });
  const toggle = await screen.findByRole("button", { name: /進行中的實驗/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(screen.getByText(suggestion.action)).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "實驗內容" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "請 Studio 幫我" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect((threadComposer as HTMLTextAreaElement).value).toContain("保留跟進筆記" + String.fromCharCode(10) + "請幫我執行呢個成長實驗");
  expect(screen.getByText("已加入草稿")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "復原加入" }));
  expect(threadComposer).toHaveValue("保留跟進筆記");
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: "記錄結果" }));
  fireEvent.change(screen.getByRole("textbox", { name: "你留意到咩？（可選）" }), { target: { value: "多咗人問產品詳情。" } });
  fireEvent.click(screen.getByRole("button", { name: "好咗" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已記錄結果 · 好咗"));
  expect(screen.getByRole("button", { name: "復原結果" })).toBeVisible();
  expect(screen.getByText("多咗人問產品詳情。")).toBeVisible();
  expect(screen.queryByRole("radio", { name: /建議先試/ })).toBeNull();
  expect(threadComposer).toHaveValue("保留跟進筆記");
  fireEvent.click(screen.getByRole("button", { name: "記住這個發現" }));
  expect(await screen.findByText("已加入品牌記憶")).toBeVisible();
  expect((await review.memory.list(null)).memories.some(memory => memory.text === "多咗人問產品詳情。" && memory.sourceKind === "manual")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "復原結果" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("結果已復原，實驗繼續追蹤。"));
  expect(threadComposer).toHaveValue("保留跟進筆記");
  expect((await review.memory.list(null)).memories.some(memory => memory.text === "多咗人問產品詳情。")).toBe(true);
});

it("keeps the revision checklist actionable only inside the checklist-launched chat thread", async () => {
  const review = createReviewClient();
  if (!review.revisionChecklist) throw new Error("Missing review revision checklist client");
  const overview = createSampleGrowthOverview();
  h.growth = { data: overview, isError: false, isPending: false, isFetching: false, refetch: vi.fn() };
  h.detail = { ...h.detail!, thread: { ...h.detail!.thread, initial_prompt: "一般貼文討論" } };
  const view = render(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
  expect(screen.queryByRole("button", { name: /重新提交前核對/ })).toBeNull();
  h.detail = { ...h.detail!, thread: { ...h.detail!.thread, initial_prompt: "保留跟進筆記\n請幫我處理一項品牌審核指出嘅修改。工作項目：New drink opening · Reel" } };
  view.rerender(<StudioReview.Provider value={review}><StudioWorkspace threadId="thread"/></StudioReview.Provider>);
  const composer = screen.getByRole("textbox", { name: "繼續討論" });
  fireEvent.change(composer, { target: { value: "保留跟進筆記" } });
  const toggle = await screen.findByRole("button", { name: /重新提交前核對/ });
  fireEvent.click(toggle);
  const checklist = toggle.closest(".cs-chk") as HTMLElement;
  const items = within(checklist).getAllByRole("listitem");
  fireEvent.click(within(items[0]).getByRole("checkbox", { name: "清楚標明付費合作關係。" }));
  await waitFor(() => expect(toggle).toHaveTextContent("已核對 1/2 項修改"));
  fireEvent.click(within(items[1]).getByRole("button", { name: "請 Studio 幫我" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect((composer as HTMLTextAreaElement).value).toContain("保留跟進筆記" + String.fromCharCode(10) + "請幫我處理一項品牌審核指出嘅修改");
  expect((composer as HTMLTextAreaElement).value).toContain("在最後行動邀請前展示完整產品。");
  expect(screen.getByText("已加入草稿")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "復原加入" }));
  expect(composer).toHaveValue("保留跟進筆記");
  fireEvent.click(toggle);
  const reopenedItems = within(checklist).getAllByRole("listitem");
  fireEvent.click(within(reopenedItems[1]).getByRole("checkbox", { name: "在最後行動邀請前展示完整產品。" }));
  await waitFor(() => expect(toggle).toHaveTextContent("已核對全部 2 項修改"));
  expect(within(checklist).getByRole("checkbox", { name: "清楚標明付費合作關係。" })).toBeChecked();
  expect(h.mutate).not.toHaveBeenCalled();
});
describe("growth coach query states", () => {
  it("shows a loading snapshot while keeping the home composer usable", () => {
    h.growth = { data: undefined, isError: false, isPending: true, isFetching: true, refetch: vi.fn() };
    render(<StudioWorkspace/>);
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(within(region).getByRole("status")).toHaveTextContent("正在整理你最新的表現與回饋");
    expect(screen.getByRole("textbox", { name: "想問甚麼？" })).toBeEnabled();
  });

  it("shows an unavailable snapshot, preserves the unsent draft and retries explicitly", () => {
    const refetch = vi.fn().mockResolvedValue({});
    h.growth = { data: undefined, isError: true, isPending: false, isFetching: false, refetch };
    const view = render(<StudioWorkspace/>);
    const field = screen.getByRole("textbox", { name: "想問甚麼？" });
    fireEvent.change(field, { target: { value: "保留這個想法" } });
    const region = screen.getByRole("region", { name: "你的成長快照" });
    expect(within(region).getByRole("alert")).toHaveTextContent("其他工作室功能仍可正常使用");
    fireEvent.click(within(region).getByRole("button", { name: "重試" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(field).toHaveValue("保留這個想法");
    h.growth = { data: undefined, isError: true, isPending: false, isFetching: true, refetch };
    view.rerender(<StudioWorkspace/>);
    expect(within(screen.getByRole("region", { name: "你的成長快照" })).getByRole("button", { name: "重試中…" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "想問甚麼？" })).toHaveValue("保留這個想法");
  });
});
