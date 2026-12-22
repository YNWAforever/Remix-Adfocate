import { useEffect, useRef, useState } from "react";
import { Check, Languages, Minimize2, RefreshCw, Share2, Sparkles, TextQuote } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { editTargets, sectionLimit, type DraftAction, type DraftProposal, type DraftRequest } from "@/lib/studio/draftEdit";
import { useStudioReview } from "@/lib/studio/review";
import { validSpan, type Span } from "@/lib/studio/selectionRewrite";
import { missingBrandTerms } from "@/lib/studio/brandProtection";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./draft-edit.css";

const actions = [
  ["shorten", Minimize2, "精簡", "Shorten"],
  ["translate", Languages, "翻譯", "Translate"],
  ["tone", TextQuote, "調整語氣", "Tone"],
  ["platform", Share2, "轉換平台", "Platform"],
] as const;
const zh: Record<string,string> = {
  English:"英文", "Traditional Chinese":"繁體中文", "Simplified Chinese":"簡體中文", Cantonese:"廣東話",
  Japanese:"日文", Korean:"韓文", Spanish:"西班牙文", French:"法文", Conversational:"口語",
  Professional:"專業", Warm:"親切", Playful:"活潑", Confident:"自信", Xiaohongshu:"小紅書",
};

export function draftSpan(text:string,start:number,end:number): Span | null {
  const value=text.slice(start,end);
  const span={start:end-value.trimStart().length,end:start+value.trimEnd().length};
  return validSpan(text,span) ? span : null;
}

type Props = {
  threadId: string;
  revision: number;
  text: string;
  initial: Span | null;
  brandTerms: string[];
  onAccept: (span: Span, replacement:string) => void;
  onClose: () => void;
  onLoginRequired: () => void;
};

export function DraftEdit({ threadId, revision, text, initial, brandTerms, onAccept, onClose, onLoginRequired }: Props) {
  const tx=useStudioText();
  const {lang}=useI18n();
  const review=useStudioReview();
  const request=review?.request ?? apiFetch;
  const [span,setSpan]=useState(initial);
  const [action,setAction]=useState<DraftAction>("shorten");
  const [target,setTarget]=useState("");
  const [instruction,setInstruction]=useState("");
  const [versions,setVersions]=useState<{latest:string; previous:string | null} | null>(null);
  const [selectedVersion,setSelectedVersion]=useState<"latest" | "previous">("latest");
  const [refining,setRefining]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const pending=useRef<AbortController | null>(null);
  const result=useRef<HTMLTextAreaElement>(null);
  const source=useRef<HTMLTextAreaElement>(null);
  const passage=span ? text.slice(span.start,span.end) : "";
  const capacity=sectionLimit-text.length+passage.length;
  const proposal=versions?.[selectedVersion] ?? null;
  const reviewing=!refining && proposal!==null;
  const over=(proposal?.length ?? 0)-capacity;
  const missing=(proposal && span) ? missingBrandTerms(passage,proposal,brandTerms) : [];
  const targetLabel=action==="translate" ? tx("目標語言","Translate to")
    : action==="tone" ? tx("語氣","Tone of voice") : tx("目標平台","Adapt for");

  useEffect(()=>()=>pending.current?.abort(),[]);
  useEffect(()=>{
    if (reviewing) result.current?.focus();
  },[reviewing]);
  useEffect(()=>{
    const el=source.current;
    if (!el) return;
    function update() {
      if (el && document.activeElement===el) setSpan(draftSpan(text,el.selectionStart,el.selectionEnd));
    }
    el.addEventListener("select",update);
    el.addEventListener("selectionchange",update);
    return ()=>{
      el.removeEventListener("select",update);
      el.removeEventListener("selectionchange",update);
    };
  },[text,reviewing,busy]);

  async function suggest() {
    if (!passage || pending.current) return;
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setError("");
    const body:DraftRequest={threadId,revision,requestId:crypto.randomUUID(),action,target,
      passage,instruction:instruction.trim(),locale:lang==="en"?"en":"zh-HK"};
    try {
      const data=await request<DraftProposal>("/assistant/draft-edit",{
        method:"POST",body:JSON.stringify(body),signal:controller.signal,
      });
      if (controller.signal.aborted) return;
      if (typeof data?.suggestion!=="string" || !data.suggestion.trim() || data.suggestion.length>sectionLimit)
        throw new Error("invalid suggestion");
      setVersions(current=>({latest:data.suggestion.trim(),previous:current?.latest ?? null}));
      setSelectedVersion("latest");
      setRefining(false);
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status===401) { setVersions(null); onLoginRequired(); return; }
      if (e instanceof ApiError && e.status===409) setVersions(null);
      setError(e instanceof ApiError && e.status===429
        ? tx("請稍候再試，原文已保留。","Please wait before trying again. The original is unchanged.")
        : e instanceof ApiError && e.status===409
          ? tx("請關閉並重新核對草稿及來源。","Close and review the draft and its sources before trying again.")
          : tx("未能取得建議。原文已保留。","Couldn’t get a suggestion. Your original is unchanged."));
    } finally {
      if (pending.current===controller) pending.current=null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <StudioDialog className="cs-draft-edit" title={tx("AI 編輯","AI edit")} onClose={onClose}>
    <div className="cs-edit-body">
      {!initial && !versions && !busy && <div className="cs-edit-source">
        <label>{tx("選取要修改的文字","Highlight the passage to edit")}
          <textarea ref={source} dir="auto" readOnly rows={4} value={text}
            onSelect={e=>setSpan(draftSpan(text,e.currentTarget.selectionStart,e.currentTarget.selectionEnd))}/>
        </label>
        <button type="button" className="cs-quiet" onClick={()=>setSpan(draftSpan(text,0,text.length))}>
          {tx("使用整段","Use whole section")}
        </button>
      </div>}
      {passage && <div className="cs-edit-original">
        <strong>{tx("原文","Original")}</strong>
        <blockquote dir="auto">{passage}</blockquote>
      </div>}
      {reviewing ? <>
        {versions?.previous != null && <div className="cs-edit-versions" role="group" aria-label={tx("比較建議版本","Compare suggestions")}>
          <button type="button" className="cs-chip" aria-pressed={selectedVersion==="previous"}
            onClick={()=>setSelectedVersion("previous")}>{tx("上一版","Previous")}</button>
          <button type="button" className="cs-chip" aria-pressed={selectedVersion==="latest"}
            onClick={()=>setSelectedVersion("latest")}>{tx("最新版","Latest")}</button>
        </div>}
        <label><span><Sparkles size={16} aria-hidden="true"/>{tx("建議版本","Suggested wording")}</span>
          <textarea dir="auto" rows={4} ref={result} value={proposal} onChange={event=>{
            if (versions) setVersions({...versions,[selectedVersion]:event.target.value});
          }}/>
        </label>
        {over>0 && <p role="alert">{tx(`段落超出上限 ${over} 字，請先精簡。`,`Shorten the suggestion by ${over} characters to fit this section.`)}</p>}
        {!over && missing.length>0 && <p role="alert" data-brand-phrase-missing="">
          {tx(`請保留品牌字句：${missing.join("、")}`,`Keep these brand phrases: ${missing.join(", ")}`)}
        </p>}
        {proposal===passage && <p role="status">{tx("文字沒有變更，可直接修改建議。","No change. You can edit the suggestion.")}</p>}
      </> : busy ? <p className="cs-edit-loading" role="status">{tx("正在準備建議…","Preparing a suggestion…")}</p> : <>
        <div className="cs-edit-modes" role="group" aria-label={tx("修改方式","Edit style")}>
          {actions.map(([id,Icon,chinese,english])=><button key={id} type="button" className="cs-chip"
            aria-pressed={action===id} onClick={()=>{
              if(id===action) return;
              setError(""); setAction(id);
              setTarget(id==="translate" && lang==="en" ? "Traditional Chinese" : editTargets[id][0]);
            }}>
            <Icon aria-hidden="true"/>{tx(chinese,english)}
          </button>)}
        </div>
        {action!=="shorten" && <label>{targetLabel}
          <select value={target} onChange={e=>setTarget(e.target.value)}>
            {editTargets[action].map(value=><option key={value} value={value}>{tx(zh[value]??value,value)}</option>)}
          </select>
        </label>}
        <label>{tx("補充指示（可選）","Additional instructions (optional)")}
          <textarea value={instruction} onChange={event=>setInstruction(event.target.value)} rows={2} maxLength={300}
            placeholder={tx("例如：保留最後的提問","For example, keep the closing question")}/>
        </label>
        <small>{review ? tx("預覽使用示例建議。","Preview uses sample suggestions.")
          : tx("只會向 AI 提交所選文字和修改指示。","Only your selection and edit instructions go to AI.")}</small>
        {error && <p role="alert">{error}</p>}
      </>}
    </div>
    <footer>
      <button type="button" className="cs-quiet" onClick={onClose}>{reviewing ? tx("拒絕","Reject") : tx("取消","Cancel")}</button>
      {reviewing ? <>
        <button type="button" className="cs-quiet" onClick={()=>setRefining(true)}>
          <RefreshCw aria-hidden="true"/>{tx("再調整","Refine")}
        </button>
        <button type="button" className="cs-action cs-primary" disabled={!span || !proposal.trim() || proposal===passage || over>0 || missing.length>0}
          onClick={()=>span && onAccept(span,proposal)}>
          <Check aria-hidden="true"/>{tx("接受修改","Accept edit")}
        </button>
      </> : <>
        {versions && !busy && <button type="button" className="cs-quiet" onClick={()=>{setError("");setRefining(false);}}>
          {tx("返回建議","Back to suggestion")}
        </button>}
        <button type="button" className="cs-action cs-primary" disabled={!span || busy} onClick={()=>void suggest()}>
          <Sparkles aria-hidden="true"/>{tx("取得建議","Suggest edit")}
        </button>
      </>}
    </footer>
  </StudioDialog>;
}
