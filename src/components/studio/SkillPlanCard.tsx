import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CircleAlert,
  CircleMinus,
  CircleSlash,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  PLAN_INSTRUCTION_LENGTH,
  buildPlanContinuation,
  completedPlanCount,
  formatPlanChecklist,
  planInstruction,
  type PlanStepResult,
  type StudioPlanReceipt,
  type StudioPlan,
} from "@/lib/studio/skillPlan";
import { CopyReply } from "./StudioReplyComparison";
import { useStudioText } from "./StudioPrimitives";
import "./skill-plan.css";

type Phase = "preview" | "running" | "complete";

export function SavedPlanReceipt({ receipt, onRecover, recovering = false, recoverDisabled = false }: {
  receipt: StudioPlanReceipt;
  onRecover?: () => void;
  recovering?: boolean;
  recoverDisabled?: boolean;
}) {
  const tx = useStudioText();
  const checklist = formatPlanChecklist(receipt);
  const attempted = receipt.steps.filter(step => step.status !== "skipped").length;
  const completed = receipt.steps.filter(step => step.status === "completed").length;
  function label(status: StudioPlanReceipt["steps"][number]["status"]) {
    if (status === "completed") return tx("已完成", "Completed");
    if (status === "unavailable") return tx("不可用", "Unavailable");
    if (status === "skipped") return tx("已略過", "Skipped");
    return tx("未執行", "Blocked");
  }
  function icon(status: StudioPlanReceipt["steps"][number]["status"]) {
    if (status === "completed") return <CheckCircle2 aria-hidden="true"/>;
    if (status === "unavailable") return <CircleAlert aria-hidden="true"/>;
    if (status === "skipped") return <CircleMinus aria-hidden="true"/>;
    return <CircleSlash aria-hidden="true"/>;
  }
  return <section className="cs-skill-plan is-complete cs-plan-saved" aria-label={tx("已完成計劃", "Completed plan")}>
    <header className="cs-plan-head">
      <div>
        <span className="cs-plan-icon"><ListChecks aria-hidden="true"/></span>
        <h3>{tx("計劃完成", "Plan completed")}</h3>
      </div>
      <span className="cs-plan-count">{tx(`${completed} / ${attempted} 步完成`, `${completed} of ${attempted} steps`)}</span>
    </header>
    <p className="cs-plan-intent">{receipt.intent}</p>
    <details className="cs-plan-receipt"><summary>{tx("查看步驟", "Show steps")}</summary>
      <ol className="cs-plan-steps">
        {receipt.steps.map(step => <li className={`cs-plan-step is-${step.status}`} key={step.id}>
          <div className="cs-plan-step-result">
            {icon(step.status)}
            <div>
              <strong>{step.title}</strong>
              <small>{step.detail}</small>
              {step.note && <em>{step.note}</em>}
            </div>
            <span className={`cs-plan-status is-${step.status}`}>{label(step.status)}</span>
          </div>
        </li>)}
      </ol>
    </details>
    <footer className="cs-plan-footer">
      <div className="cs-plan-secondary">
        <CopyReply text={checklist} label={tx("複製計劃清單", "Copy plan checklist")}/>
        {receipt.recoveryRef && onRecover && <button type="button" className="cs-plan-action" disabled={recovering || recoverDisabled} onClick={onRecover}>
          {recovering ? <span className="cs-plan-dot" aria-hidden="true"/> : <RotateCcw aria-hidden="true"/>}
          {recovering ? tx("正在準備新計劃…", "Preparing a fresh plan…") : tx("檢視餘下步驟", "Review remaining work")}
        </button>}
      </div>
    </footer>
    {recovering && <p className="cs-plan-live" role="status">{tx("正在重新準備計劃…", "Preparing a fresh plan…")}</p>}
  </section>;
}

export function SkillPlanCard({ plan, phase, results = [], error, instruction: instructionProp, requiresReplan = false, replanning = false, onInstructionChange, onRun, onReplan, onCancel, onDismiss }: {
  plan: StudioPlan;
  phase: Phase;
  results?: PlanStepResult[];
  error?: string;
  instruction?: string;
  requiresReplan?: boolean;
  replanning?: boolean;
  onInstructionChange?: (value: string) => void;
  onRun: (selectedStepIds: string[], instruction: string) => void;
  onReplan?: () => void;
  onCancel: () => void;
  onDismiss: () => void;
}) {
  const tx = useStudioText();
  const [selected, setSelected] = useState<string[]>(() => plan.steps.filter(step => step.selected).map(step => step.id));
  const [localInstruction, setLocalInstruction] = useState(instructionProp ?? "");
  const instruction = instructionProp ?? localInstruction;
  const [showInstruction, setShowInstruction] = useState(() => Boolean(instructionProp));
  const heading = useRef<HTMLHeadingElement>(null);
  const instructionField = useRef<HTMLTextAreaElement>(null);
  const focusInstruction = useRef(false);
  const byId = new Map(results.map(result => [result.stepId, result]));
  const count = completedPlanCount(results);
  const title = phase === "preview"
    ? tx("建議計劃", "Proposed plan")
    : phase === "running"
      ? tx("正在執行計劃", "Running plan")
      : tx("計劃完成", "Plan completed");
  const meta = phase === "complete"
    ? tx(`${count.completed} / ${count.attempted} 步完成`, `${count.completed} of ${count.attempted} steps`)
    : tx(`${plan.steps.length} 個步驟`, `${plan.steps.length} steps`);
  const completedReceipt: StudioPlanReceipt | undefined = phase === "complete"
    ? {
      intent: plan.intent,
      locale: plan.locale,
      steps: plan.steps.map(step => {
        const result = byId.get(step.id);
        return {
          id: step.id,
          title: step.title,
          detail: step.detail,
          kind: step.kind,
          status: result?.status ?? "blocked",
          ...(result?.note ? { note: result.note } : {}),
        };
      }),
    }
    : undefined;
  const canContinue = phase === "complete" && !!onReplan
    && Boolean(buildPlanContinuation(plan, results)?.remaining.some(step => step.kind === "lookup"));

  useEffect(() => {
    if (phase === "preview" || phase === "complete") heading.current?.focus();
  }, [phase]);
  useEffect(() => {
    if (!focusInstruction.current) return;
    if (phase !== "preview") {
      focusInstruction.current = false;
      return;
    }
    if (!showInstruction) return;
    focusInstruction.current = false;
    instructionField.current?.focus();
  }, [phase, showInstruction]);

  function statusLabel(result?: PlanStepResult) {
    if (result?.status === "completed") return tx("已完成", "Completed");
    if (result?.status === "unavailable") return tx("不可用", "Unavailable");
    if (result?.status === "skipped") return tx("已略過", "Skipped");
    return tx("未執行", "Blocked");
  }

  function statusIcon(result?: PlanStepResult) {
    if (result?.status === "completed") return <CheckCircle2 aria-hidden="true"/>;
    if (result?.status === "unavailable") return <CircleAlert aria-hidden="true"/>;
    if (result?.status === "skipped") return <CircleMinus aria-hidden="true"/>;
    return <CircleSlash aria-hidden="true"/>;
  }

  function toggle(id: string) {
    setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }

  function changeInstruction(value: string) {
    if (instructionProp === undefined) setLocalInstruction(value);
    onInstructionChange?.(value);
  }

  const stepList = <ol className="cs-plan-steps">
    {plan.steps.map(step => {
      const result = byId.get(step.id);
      return <li className={`cs-plan-step is-${phase}${result ? " is-" + result.status : ""}`} key={step.id}>
        {phase === "preview"
          ? <label className="cs-plan-check">
              <input type="checkbox" checked={selected.includes(step.id)} aria-label={step.title}
                disabled={requiresReplan || replanning} onChange={() => toggle(step.id)}/>
              <span><strong>{step.title}</strong><small>{step.detail}</small></span>
            </label>
          : <div className="cs-plan-step-result">
              {phase === "running" ? <span className="cs-plan-dot" aria-hidden="true"/> : statusIcon(result)}
              <div>
                <strong>{step.title}</strong>
                <small>{step.detail}</small>
                {result?.note && <em>{result.note}</em>}
              </div>
              {phase === "complete" && <span className={`cs-plan-status is-${result?.status ?? "blocked"}`}>{statusLabel(result)}</span>}
            </div>}
      </li>;
    })}
  </ol>;

  return <section className={`cs-skill-plan is-${phase}`} aria-labelledby={`skill-plan-${plan.token}`}
    aria-busy={phase === "running" || replanning || undefined}>
    <header className="cs-plan-head">
      <div>
        <span className="cs-plan-icon"><ListChecks aria-hidden="true"/></span>
        <h3 ref={heading} tabIndex={-1} id={`skill-plan-${plan.token}`}>{title}</h3>
      </div>
      <span className="cs-plan-count">{meta}</span>
    </header>
    {phase !== "complete" && <p className="cs-plan-intent">{plan.intent}</p>}
    {phase === "complete"
      ? <details className="cs-plan-receipt"><summary>{tx("查看詳情", "Show details")}</summary>{stepList}</details>
      : stepList}
    {phase === "preview" && showInstruction && !requiresReplan && <div className="cs-plan-instruction">
      <label htmlFor={`plan-instruction-${plan.token}`}>{tx("補充指示（可省略）", "Additional instruction (optional)")}</label>
      <textarea ref={instructionField} id={`plan-instruction-${plan.token}`} rows={2} value={instruction} maxLength={PLAN_INSTRUCTION_LENGTH}
        aria-describedby={`plan-instruction-count-${plan.token}`}
        disabled={replanning} onChange={event => changeInstruction(event.target.value)}/>
      <small id={`plan-instruction-count-${plan.token}`}>{instruction.length} / {PLAN_INSTRUCTION_LENGTH}</small>
    </div>}
    {error && <p className="cs-plan-error" role="alert">{error}</p>}
    {phase === "running" && <p className="cs-plan-live" role="status">{tx("正在執行計劃…", "Running plan…")}</p>}
    {replanning && <p className="cs-plan-live" role="status">{tx("正在重新準備計劃…", "Preparing a fresh plan…")}</p>}
    {phase !== "running" && <footer className="cs-plan-footer">
      {phase === "preview" ? <>
        <div className="cs-plan-secondary">
          <button type="button" className="cs-plan-action" disabled={replanning} onClick={onCancel}><X aria-hidden="true"/>{tx("取消", "Cancel")}</button>
          {!showInstruction && !requiresReplan && !replanning && <button type="button" className="cs-plan-action" onClick={() => {
            focusInstruction.current = true;
            setShowInstruction(true);
          }}>
            <Plus aria-hidden="true"/>{tx("加入指示", "Add instruction")}
          </button>}
        </div>
        {requiresReplan && onReplan
          ? <button type="button" className="cs-plan-run" disabled={replanning} onClick={onReplan}>
              {replanning ? <span className="cs-plan-dot" aria-hidden="true"/> : <RotateCcw aria-hidden="true"/>}
              {replanning ? tx("正在重新準備…", "Preparing a fresh plan…") : tx("重新準備計劃", "Plan again")}
            </button>
          : <button type="button" className="cs-plan-run" disabled={!selected.length || requiresReplan || replanning}
              onClick={() => onRun(plan.steps.filter(step => selected.includes(step.id)).map(step => step.id), planInstruction(instruction))}>
              <Play aria-hidden="true"/>{tx(`執行 ${selected.length} 個步驟`, `Run ${selected.length} ${selected.length === 1 ? "step" : "steps"}`)}
            </button>}
        {!requiresReplan && !selected.length && <span className="cs-plan-hint" role="status">{tx("請至少選一個步驟。", "Select at least one step.")}</span>}
      </> : <>
        {completedReceipt && <div className="cs-plan-secondary">
          <CopyReply text={formatPlanChecklist(completedReceipt)} label={tx("複製計劃清單", "Copy plan checklist")}/>
          {canContinue && <button type="button" className="cs-plan-action" disabled={replanning} onClick={onReplan}>
            {replanning ? <span className="cs-plan-dot" aria-hidden="true"/> : <RotateCcw aria-hidden="true"/>}
            {replanning ? tx("正在準備新計劃…", "Preparing a fresh plan…") : tx("檢視餘下步驟", "Review remaining work")}
          </button>}
        </div>}
        <button type="button" className="cs-plan-action" onClick={onDismiss}>{tx("知道了", "Dismiss")}</button>
      </>}
    </footer>}
  </section>;
}
