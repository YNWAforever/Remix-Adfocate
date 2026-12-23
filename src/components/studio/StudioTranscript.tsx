import { RewriteSelection } from "./RewriteSelection";
import { parseEdit, rewriteWindow, visibleRequest } from "@/lib/studio/selectionRewrite";
import { RefineReply } from "./RefineReply";
import { Fragment, useRef, type ReactNode } from "react";
import { BookmarkPlus, CopyPlus } from "lucide-react";
import { earlierReplies } from "@/lib/studio/revision";
import { BriefAction, CompareReplies, CopyReply, ReplyText, renderedReplyText } from "./StudioReplyComparison";
import type { StudioMessage, StudioToolDetail } from "@/lib/studio/types";
import { Sprout, useStudioText } from "./StudioPrimitives";
import { SavedPlanReceipt } from "./SkillPlanCard";

const toolLabels: Record<string, [string, string]> = {
  get_my_points: ["積分", "Points"],
  get_my_missions: ["我的任務", "My missions"],
  get_my_mission_requirements: ["任務要求", "Mission requirements"],
  get_my_earnings: ["收益", "Earnings"],
  get_open_missions: ["公開任務", "Open missions"],
  get_my_redemptions: ["兌換記錄", "Redemptions"],
  get_my_notifications: ["通知", "Notifications"],
  get_my_points_history: ["積分紀錄", "Point history"],
  get_my_earnings_history: ["收益紀錄", "Earnings history"],
  get_my_recent_threads: ["近期討論", "Recent discussions"],
  get_my_saved_briefs: ["已存簡報", "Saved briefs"],
  get_my_review_history: ["審核記錄", "Review history"],
  get_my_wallet_ledger: ["積分與收益", "Points & earnings"],
  get_my_growth_overview: ["成長概覽", "Growth overview"],
  list_open_missions: ["公開任務", "Open missions"],
  propose_brief: ["草擬簡報", "Draft brief"],
};

export function ToolSummary({ tools = [], details = [] }: { tools?: string[]; details?: StudioToolDetail[] }) {
  const tx = useStudioText();
  if (!tools.length) return null;
  function label(name: string) {
    const known = toolLabels[name.split("__").at(-1)!];
    if (known) return tx(...known);
    return name.startsWith("mcp__") ? tx("已連接技能", "Connected skill") : tx("其他資料", "Other data");
  }
  const labels = [...new Set(tools.map(label))];
  return <div className="cs-tools">
    <div className="s-row" aria-label={tx("已查閱的資料", "Data checked")}>
      {labels.map(name => <span className="s-tag ghost" key={name}>{name}</span>)}
    </div>
    <details className="s-why"><summary>{tx("為什麼這個答案？", "Why this answer?")}</summary>
      {details.length ? <ul>{details.map((detail, i) => <li key={i}>
        {detail.server && detail.server + " · "}{label(detail.tool)} · {detail.outcome ?? tx("未記錄", "not recorded")}
      </li>)}</ul> : <p>{labels.join(" · ")}</p>}
    </details>
  </div>;
}

type Refine = (request: string) => boolean;

function Answer({ message, appliedReply, decision, onDraft, onRefine, earlier, onRewrite, onKeep, back }: { appliedReply?: number; back: number; onRewrite?: (request:string) => void; onKeep?: (text: string) => void; earlier?: StudioMessage[]; onRefine?: Refine; message: StudioMessage; decision?: string; onDraft?: (text: string) => void }) {
  const tx = useStudioText();
  const rendered = useRef<HTMLDivElement>(null);
  const displayed = decision ?? message.content;
  function keepNote() {
    let selected = "";
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount && rendered.current) {
      const range = selection.getRangeAt(0);
      if (rendered.current.contains(range.commonAncestorContainer)) selected = selection.toString();
    }
    onKeep?.(selected.trim() ? selected : renderedReplyText(rendered.current, displayed));
  }
  return <article className="cs-answer" tabIndex={-1} data-chat-message={message.id}>
    <div className="cs-byline"><Sprout small/>KOCmax</div>
    <ReplyText ref={rendered} text={displayed}/>
    <ToolSummary tools={message.tools} details={message.tool_details}/>
    {decision === undefined && <div className="cs-row">
      <CopyReply text={() => renderedReplyText(rendered.current, displayed)}/>
      {earlier && <CompareReplies key={appliedReply} earlier={earlier} latest={message} onDraft={onDraft}/>}
      {onDraft && <BriefAction text={message.content} onDraft={onDraft}/>}
      {onRefine && <RefineReply onAdd={onRefine} text={message.content} onRegenerate={onRewrite}/>}
      {onRewrite && <RewriteSelection key={message.id + ":" + back} text={message.content} back={back} onRewrite={onRewrite}/>}
      {onKeep && <button type="button" className="cs-quiet"
        title={tx("保留選取文字；沒有選取時保留整則回覆。", "Keeps selected text, or the whole reply when nothing is selected.")}
        onMouseDown={event => event.preventDefault()} onClick={keepNote}>
        <BookmarkPlus aria-hidden="true"/>{tx("保留為筆記", "Keep as note")}
      </button>}
    </div>}
  </article>;
}

export function StudioTranscript({ messages, appliedReply, unsaved, busy, hideLatestPlan = false, onDraft, onReuse, onRewrite, onRefine, onKeep, onRecoverPlan, recoveringPlan, decision, children }: {
  appliedReply?: number;
  messages: StudioMessage[]; busy: boolean; hideLatestPlan?: boolean; onDraft?: (text: string) => void; decision?: string; children: ReactNode;
  onReuse?: (text: string) => void;
  onRewrite?: (request: string) => void;
  onRefine?: Refine;
  onKeep?: (text: string) => void;
  onRecoverPlan?: (recoveryRef: string) => void;
  recoveringPlan?: string | null;
  unsaved: { id: string; role: "user" | "assistant"; content: string; pending?: boolean }[];
}) {
  const tx = useStudioText();
  return <section className="s-chat cs-log" aria-label={tx("對話紀錄", "Messages")} aria-busy={busy}>
    {!messages.length && !unsaved.length && <p className="cs-empty">{tx("寫下你的想法，或加入參考資料。", "Describe your idea or add a source.")}</p>}
    {messages.map((m, i) => m.role === "assistant"
      ? <Fragment key={m.id}>
          {m.plan && !(hideLatestPlan && i === messages.length-1) && <SavedPlanReceipt
            receipt={m.plan}
            recovering={Boolean(m.plan.recoveryRef && recoveringPlan === m.plan.recoveryRef)}
            recoverDisabled={busy}
            onRecover={m.plan.recoveryRef && onRecoverPlan ? () => onRecoverPlan(m.plan!.recoveryRef!) : undefined}/>}
          <Answer message={m} appliedReply={appliedReply} back={(messages.length-1-i)/2}
            onRewrite={!busy && !unsaved.length && !decision && m.content.trim() && m.content.length <= 6000 &&
              (messages.length-1-i) % 2 === 0 && messages.length-1-i < 2*rewriteWindow ? onRewrite : undefined}
            onRefine={i === messages.length-1 && !busy ? onRefine : undefined}
            earlier={i === messages.length-1 && onRefine && !busy && !unsaved.length && decision === undefined ? earlierReplies(messages) : undefined}
            decision={i === messages.length-1 ? decision : undefined} onDraft={i === messages.length-1 && !busy ? onDraft : undefined}
            onKeep={onKeep}/>
        </Fragment>
      : <div className="cs-prompt" key={m.id}>
          <div className="cs-user" tabIndex={-1} data-chat-message={m.id} id={`cs-prompt-${m.id}`}>{visibleRequest(m.content)}</div>
          {onReuse && !parseEdit(m.content) && <button type="button" className="cs-icon cs-reuse"
            aria-describedby={`cs-prompt-${m.id}`}
            aria-label={tx("重用這則訊息", "Reuse this message")}
            title={tx("加入草稿再修改", "Add to draft and edit")}
            onClick={() => onReuse(m.content)}>
            <CopyPlus aria-hidden="true"/>
          </button>}
        </div>)}
    {unsaved.map(m => <div className={m.role === "user" ? "cs-user" : "cs-answer"} key={m.id}>
      {m.role === "user" ? visibleRequest(m.content) : m.content}
      {m.role === "assistant" && <small>{tx("未保存 · 建議內容", "Not saved · proposal")}</small>}
      {m.pending && <small>{tx("已送出 · 等待結果", "Sent · waiting for result")}</small>}
    </div>)}
    {children}
  </section>;
}
