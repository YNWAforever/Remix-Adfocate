import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, FlaskConical, Undo2, X } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { memoryCategoryFor, type MemoryHubClient } from "@/lib/studio/memory";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import {
  growthExperimentStudioPrompt,
  isGrowthExperimentOutcome,
  suggestGrowthExperiments,
  type GrowthExperimentClient,
  type GrowthExperimentOutcome,
  type GrowthExperimentState,
} from "@/lib/studio/growthExperiment";
import { useStudioText } from "./StudioPrimitives";
import "./growth-experiment.css";

type ErrorCode = "load" | "confirm" | "complete" | "undo" | null;
type RememberStatus = "saving" | "saved" | "duplicate" | "limit" | "failed";
const EMPTY: GrowthExperimentState = { active: null, history: [] };
function outcomeLabel(outcome: GrowthExperimentOutcome, en: boolean): string {
  if (outcome === "better") return en ? "Better" : "好咗";
  if (outcome === "similar") return en ? "About the same" : "差不多";
  return en ? "Not sure" : "未確定";
}
function completedDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  return `${parts.find(part => part.type === "year")?.value ?? ""}-${parts.find(part => part.type === "month")?.value ?? ""}-${parts.find(part => part.type === "day")?.value ?? ""}`;
}

/** Disconnected preview capability. Production renders nothing unless an approved experiment client is supplied. */
export function GrowthExperimentCapsule({ overview, client, brandId, onAsk, placement = "home", memory }: {
  overview: CreatorGrowthOverview;
  client: GrowthExperimentClient;
  brandId: string | null;
  onAsk: (prompt: string) => boolean | void;
  placement?: "home" | "thread";
  memory?: MemoryHubClient;
}) {
  const thread = placement === "thread";
  const tx = useStudioText();
  const { lang } = useI18n();
  const en = lang === "en";
  const locale = en ? "en" : "zh-HK";
  const suggestions = useMemo(() => suggestGrowthExperiments(overview, locale), [overview, locale]);
  const panelId = useId();
  const [state, setState] = useState<GrowthExperimentState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [selectedGoal, setSelectedGoal] = useState<string | null>(null);
  const [action, setAction] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcomeMode, setOutcomeMode] = useState(false);
  const [reflection, setReflection] = useState("");
  const [notice, setNotice] = useState(false);
  const [completedHere, setCompletedHere] = useState(false);
  const [rememberState, setRememberState] = useState<{ key: string; status: RememberStatus } | null>(null);
  const [error, setError] = useState<ErrorCode>(null);
  const request = useRef<{ fingerprint: string; id: string } | null>(null);
  const rememberRequest = useRef<{ fingerprint: string; id: string } | null>(null);
  const suggestion = suggestions.find(item => item.goal === selectedGoal) ?? suggestions[0];

  useEffect(() => {
    let active = true;
    setLoading(true); setError(null); setOpen(false); setOutcomeMode(false); setReflection(""); setNotice(false); setCompletedHere(false); setRememberState(null); request.current = null; rememberRequest.current = null; setSelectedGoal(null);
    void client.read(brandId).then(next => { if (active) { setState(next); setLoading(false); } }).catch(() => { if (active) { setState(EMPTY); setLoading(false); setError("load"); } });
    return () => { active = false; };
  }, [client, brandId]);

  function toggle() {
    setError(null);
    setOpen(current => {
      const next = !current;
      if (next && !state.active && suggestion) setAction(suggestion.action);
      return next;
    });
  }
  function choose(goal: string) {
    const next = suggestions.find(item => item.goal === goal);
    if (!next) return;
    setSelectedGoal(goal); setAction(next.action); setError(null); request.current = null;
  }
  async function confirm() {
    if (busy || !suggestion || !action.trim()) return;
    const draft = { goal: suggestion.goal, title: suggestion.title, action, measure: suggestion.measure, baseline: suggestion.baseline, checkGuidance: suggestion.checkGuidance };
    const fingerprint = JSON.stringify(draft);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, id: crypto.randomUUID() };
    setBusy(true); setError(null);
    try {
      setState(await client.confirm({ brandId, requestId: request.current.id, draft }));
      request.current = null;
      setNotice(false);
      setCompletedHere(false);
      setRememberState(null);
      rememberRequest.current = null;
    } catch { setError("confirm"); } finally { setBusy(false); }
  }
  async function complete(outcome: GrowthExperimentOutcome) {
    if (busy || !state.active || !isGrowthExperimentOutcome(outcome)) return;
    setBusy(true); setError(null);
    try {
      setState(await client.complete({ brandId, id: state.active.id, outcome, reflection: reflection.trim() || null }));
      setOutcomeMode(false);
      setReflection("");
      setNotice(false);
      setCompletedHere(thread);
      setRememberState(null);
      rememberRequest.current = null;
      setSelectedGoal(null);
      if (suggestions[0]) setAction(suggestions[0].action);
    } catch { setError("complete"); } finally { setBusy(false); }
  }
  async function rememberReflection(id: string, value: string) {
    if (!memory || rememberState?.status === "saving") return;
    const fingerprint = `${id}:${value}`;
    if (rememberRequest.current?.fingerprint !== fingerprint) rememberRequest.current = { fingerprint, id: crypto.randomUUID() };
    setRememberState({ key: fingerprint, status: "saving" });
    try {
      await memory.create({ requestId: rememberRequest.current.id, brandId, text: value, category: memoryCategoryFor(value), sourceKind: "manual" });
      setRememberState({ key: fingerprint, status: "saved" });
    } catch (error) {
      if (error instanceof ApiError && error.code === "DUPLICATE_MEMORY") setRememberState({ key: fingerprint, status: "duplicate" });
      else if (error instanceof ApiError && error.code === "MEMORY_LIMIT") setRememberState({ key: fingerprint, status: "limit" });
      else setRememberState({ key: fingerprint, status: "failed" });
    }
  }
  async function undoOutcome() {
    const latest = state.history[0];
    if (busy || !latest) return;
    setBusy(true); setError(null);
    try {
      setState(await client.undoComplete({ brandId, id: latest.id }));
      setOutcomeMode(false);
      setReflection("");
      setSelectedGoal(null);
      setCompletedHere(false);
      setRememberState(null);
      rememberRequest.current = null;
      setNotice(true);
    } catch { setError("undo"); } finally { setBusy(false); }
  }

  if (loading) return thread ? null : <div className="cs-exp cs-exp-compact" role="status"><FlaskConical aria-hidden="true"/><span>{tx("正在整理下一個小實驗…", "Finding a small experiment…")}</span></div>;
  const active = state.active;
  if (thread ? (!active && !completedHere) : !suggestions.length) return null;
  if (error === "load" && !active) return null;
  const last = state.history[0] ?? null;
  const threadResult = thread && !active && completedHere ? last : null;
  const reflectionKey = last?.reflection ? `${last.id}:${last.reflection}` : "";
  const rememberStatus: RememberStatus | "idle" = rememberState?.key === reflectionKey ? rememberState.status : "idle";
  const older = state.history.slice(1);
  const errorMessage = error === "confirm"
    ? tx("未能確認實驗，你嘅修改仍然保留。再試一次就可以。", "Could not confirm the experiment. Your edit is still here, so you can try again.")
    : error === "complete" ? tx("未能記錄結果，再試一次就可以。", "Could not record the result. Please try again.")
      : error === "undo" ? tx("未能復原結果，之前嘅記錄仍然保留。再試一次就可以。", "Could not undo the outcome. The recorded result is still here, so please try again.") : "";

  return <div className={thread ? "cs-exp cs-exp-thread" : "cs-exp"}>
    <button type="button" className="cs-exp-toggle" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
      <span className="cs-exp-icon" aria-hidden="true"><FlaskConical/></span>
      <span className="cs-exp-summary">
        <small>{active ? tx("進行中的實驗", "Experiment in progress") : threadResult ? tx("已記錄結果", "Result recorded") : tx("下一個小實驗", "Next small experiment")}</small>
        <strong>{active ? active.title : threadResult ? threadResult.title : suggestion?.title}</strong>
      </span>
      <ChevronDown className={open ? "cs-exp-chevron open" : "cs-exp-chevron"} aria-hidden="true"/>
    </button>
    {open && <div id={panelId} className="cs-exp-body">
      {active ? <>
        <div className="cs-exp-heading"><span className="cs-exp-badge">{tx("追蹤中", "Tracking")}</span><strong>{active.title}</strong></div>
        {notice && <p className="cs-exp-recorded" role="status"><Check aria-hidden="true"/><span>{tx("結果已復原，實驗繼續追蹤。", "Outcome undone. Tracking this experiment again.")}</span></p>}
        <p className="cs-exp-action">{active.action}</p>
        <dl className="cs-exp-facts">
          <div><dt>{tx("比較甚麼", "What to compare")}</dt><dd>{active.measure}</dd></div>
          <div><dt>{tx("起點", "Starting point")}</dt><dd>{active.baseline}</dd></div>
        </dl>
        <p className="cs-exp-check">{active.checkGuidance}</p>
        {!outcomeMode ? <div className="cs-exp-actions">
          <button type="button" className="cs-exp-primary" disabled={busy} onClick={() => {
            const accepted = onAsk(growthExperimentStudioPrompt(active, locale));
            if (accepted !== false) setOpen(false);
          }}>{tx("請 Studio 幫我", "Ask Studio for help")}</button>
          <button type="button" className="cs-exp-secondary" disabled={busy} onClick={() => setOutcomeMode(true)}>{tx("記錄結果", "Record result")}</button>
          <button type="button" className="cs-exp-quiet" disabled={busy} onClick={() => setOpen(false)}>{tx("稍後再睇", "Close for now")}</button>
        </div> : <div className="cs-exp-outcome">
          <p>{tx("試完之後，結果同之前點比？", "After you try it, how did it compare?")}</p>
          <label className="cs-exp-reflection">
            <span>{tx("你留意到咩？（可選）", "What did you notice? (optional)")}</span>
            <textarea rows={2} maxLength={180} disabled={busy} value={reflection} onChange={event => { setReflection(event.target.value); setError(null); }}/>
          </label>
          <div className="cs-exp-outcome-buttons">
            {(["better", "similar", "unsure"] as const).map(value => <button type="button" key={value} disabled={busy} onClick={() => void complete(value)}>{outcomeLabel(value, en)}</button>)}
          </div>
          <button type="button" className="cs-exp-quiet" disabled={busy} onClick={() => setOutcomeMode(false)}><X aria-hidden="true"/>{tx("取消", "Cancel")}</button>
        </div>}
      </> : <>
        {last && <div className="cs-exp-result">
          <div className="cs-exp-result-row">
            <p className="cs-exp-recorded" role="status"><Check aria-hidden="true"/><span>{tx("已記錄結果", "Result recorded")} · {outcomeLabel(last.outcome ?? "unsure", en)} · {last.title}</span></p>
            <button type="button" className="cs-exp-secondary cs-exp-undo-result" disabled={busy} onClick={() => void undoOutcome()}><Undo2 aria-hidden="true"/>{tx("復原結果", "Undo result")}</button>
          </div>
          {last.reflection && <div className="cs-exp-reflection-box">
            <p className="cs-exp-reflection-note">{last.reflection}</p>
            {memory && <div className="cs-exp-remember-row">
              {rememberStatus === "saved" || rememberStatus === "duplicate"
                ? <span className="cs-exp-remembered" aria-live="polite"><Check aria-hidden="true"/>{rememberStatus === "saved" ? tx("已加入品牌記憶", "Saved to brand memory") : tx("已在品牌記憶", "Already in brand memory")}</span>
                : <button type="button" className="cs-exp-secondary cs-exp-remember-button" disabled={rememberStatus === "saving"} onClick={() => void rememberReflection(last.id, last.reflection!)}>{rememberStatus === "saving" ? tx("儲存中…", "Saving…") : rememberStatus === "failed" ? tx("再試一次", "Try again") : tx("記住這個發現", "Save to brand memory")}</button>}
            </div>}
            {rememberStatus === "limit" && <p className="cs-exp-error" role="alert">{tx("品牌記憶已滿，請先整理 Memory Hub。", "Brand memory is full. Tidy it in Memory Hub first.")}</p>}
            {rememberStatus === "failed" && <p className="cs-exp-error" role="alert">{tx("未能儲存到品牌記憶，結果仍然保留。", "Could not save to brand memory. Your result is still here.")}</p>}
          </div>}
        </div>}
        {!thread && older.length > 0 && <section className="cs-exp-history" aria-label={tx("過去實驗", "Past experiments")}>
          <h4>{tx("過去實驗", "Past experiments")}</h4>
          <ul>{older.map(item => {
            const date = completedDate(item.completedAt);
            return <li key={item.id}>
              <div className="cs-exp-history-row"><span>{outcomeLabel(item.outcome ?? "unsure", en)}</span>{date && <small>{date}</small>}</div>
              <strong>{item.title}</strong>
              {item.reflection && <p>{item.reflection}</p>}
            </li>;
          })}</ul>
        </section>}
        {!thread && suggestions.length > 1 && <div className="cs-exp-options" role="radiogroup" aria-label={tx("選擇實驗方向", "Choose an experiment direction")}>
          {suggestions.map(item => <button type="button" role="radio" aria-checked={suggestion?.goal === item.goal} key={item.goal} onClick={() => choose(item.goal)}>
            {item.recommended && <small>{tx("建議先試", "Suggested")}</small>}
            <span>{item.title}</span>
          </button>)}
        </div>}
        {!thread && suggestion && <>
          <p className="cs-exp-why">{suggestion.why}</p>
          <label className="cs-exp-edit"><span>{tx("可以修改實驗內容", "Edit the experiment")}</span>
            <textarea aria-label={tx("實驗內容", "Experiment action")} rows={3} maxLength={280} value={action} onChange={event => { setAction(event.target.value); setError(null); request.current = null; }}/>
          </label>
          <small className="cs-exp-count" aria-live="polite">{Array.from(action).length}/280</small>
          <dl className="cs-exp-facts">
            <div><dt>{tx("比較甚麼", "What to compare")}</dt><dd>{suggestion.measure}</dd></div>
            <div><dt>{tx("起點", "Starting point")}</dt><dd>{suggestion.baseline}</dd></div>
          </dl>
          <p className="cs-exp-check">{suggestion.checkGuidance}</p>
          {error === "confirm" && errorMessage && <p className="cs-exp-error" role="alert">{errorMessage}</p>}
          <div className="cs-exp-actions">
            <button type="button" className="cs-exp-primary" disabled={busy || !action.trim()} onClick={() => void confirm()}>{busy ? tx("儲存中…", "Saving…") : tx("確認實驗", "Confirm experiment")}</button>
            <button type="button" className="cs-exp-quiet" disabled={busy} onClick={() => setOpen(false)}>{tx("暫時唔試", "Not now")}</button>
          </div>
        </>}
      </>}
      {(error === "complete" || error === "undo") && errorMessage && <p className="cs-exp-error" role="alert">{errorMessage}</p>}
    </div>}
  </div>;
}