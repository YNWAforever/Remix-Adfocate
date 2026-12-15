import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, ClipboardCopy, Eye, LockKeyhole, PanelRightClose, Pencil } from "lucide-react";
import { useStudioText } from "./StudioPrimitives";
import "./brief-workspace.css";

type Props = {
  split: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  position: RefObject<number>;
  status: ReactNode;
  feedback: string;
  confirmCopy: ReactNode;
  count: number;
  canSave: boolean;
  onSave: () => void;
  onCollapse: () => void;
  onCopy?: () => void;
  copyState?: "idle" | "done" | "failed";
  onDiscard?: () => void;
  coach?: (onReview: (sectionId: string) => void) => ReactNode;
  preview: (onEdit: () => void) => ReactNode;
  children: ReactNode;
};

export function BriefWorkspace({ split, heading, position, status, feedback, confirmCopy,
  count, canSave, onSave, onCollapse, onCopy, copyState = "idle", onDiscard, coach, preview, children }: Props) {
  const tx = useStudioText();
  const pane = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | "first" | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const Collapse = split ? PanelRightClose : ChevronDown;
  const label = tx("收起簡報", "Collapse brief");
  const previewLabel = previewing ? tx("編輯簡報", "Edit brief") : tx("預覽簡報", "Preview brief");

  function focusBrief(target: string | "first") {
    if (previewing) {
      pendingFocus.current = target;
      setPreviewing(false);
      return;
    }
    const element = target === "first"
      ? body.current?.querySelector<HTMLElement>("textarea, button:not(:disabled)")
      : document.getElementById("brief-" + target);
    element?.focus();
    element?.scrollIntoView?.({ block: "center" });
  }

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    el.scrollTop = position.current;
    return () => { position.current = el.scrollTop; };
  }, [position]);

  useLayoutEffect(() => {
    if (previewing || pendingFocus.current === null) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    const element = target === "first"
      ? body.current?.querySelector<HTMLElement>("textarea, button:not(:disabled)")
      : document.getElementById("brief-" + target);
    element?.focus();
    element?.scrollIntoView?.({ block: "center" });
  }, [previewing]);

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    function collapseOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        event.keyCode === 229 || event.target instanceof HTMLSelectElement ||
        (event.target instanceof Element && event.target.closest("dialog"))) return;
      event.stopPropagation();
      onCollapse();
    }
    el.addEventListener("keydown", collapseOnEscape);
    return () => el.removeEventListener("keydown", collapseOnEscape);
  }, [onCollapse]);

  return <section ref={pane} className="cs-brief-workspace" role="tabpanel" id="studio-panel-brief"
    aria-labelledby="studio-tab-brief">
    <header className="cs-brief-header">
      <div>
        <h2 tabIndex={-1} ref={heading}>{tx("你的拍攝簡報", "Your shooting brief")}</h2>
        <span>{status}</span>
      </div>
      <div className="cs-brief-tools">
        <button type="button" className="cs-icon" aria-label={previewLabel} title={previewLabel}
          onClick={() => { setConfirmDiscard(false); setPreviewing(current => !current); }}>
          {previewing ? <Pencil aria-hidden="true"/> : <Eye aria-hidden="true"/>}
        </button>
        {onCopy && <button type="button" className="cs-icon"
          aria-label={copyState === "done" ? tx("已複製整份簡報","Copied the whole brief") : copyState === "failed" ? tx("請手動複製","Copy manually") : tx("複製整份簡報","Copy the whole brief")}
          title={copyState === "failed" ? tx("瀏覽器未允許複製","The browser blocked copying") : tx("複製整份簡報","Copy the whole brief")}
          onClick={onCopy}>{copyState === "done" ? <Check aria-hidden="true"/> : <ClipboardCopy aria-hidden="true"/>}</button>}
        <button type="button" className="cs-icon" aria-label={label} title={label} onClick={onCollapse}>
          <Collapse aria-hidden="true"/>
        </button>
      </div>
    </header>
    <div className="cs-brief-body" ref={body}>
      {coach && <div className="cs-brief-coach-slot">{coach(focusBrief)}</div>}
      <div className="cs-brief-content">{previewing ? preview(() => focusBrief("first")) : children}</div>
    </div>
    <footer className="cs-brief-footer">
      {confirmDiscard && onDiscard
        ? <div className="cs-brief-feedback s-row" role="alert">
            <span>{tx("放棄所有未保存的修改，回到上次保存的版本？", "Discard all unsaved changes and return to the last saved version?")}</span>
            <button type="button" className="s-btn" onClick={() => setConfirmDiscard(false)}>{tx("繼續編輯", "Keep editing")}</button>
            <button type="button" className="s-btn s-primary" onClick={() => { setConfirmDiscard(false); onDiscard(); }}>{tx("放棄修改", "Discard")}</button>
          </div>
        : confirmCopy || (feedback && <div className="cs-brief-feedback" role="status">{feedback}</div>)}
      <div className="cs-brief-actions">
        <span>{tx(`${count} 個段落`, count === 1 ? "1 section" : `${count} sections`)}</span>
        {onDiscard && !confirmDiscard && <button type="button" className="s-btn" onClick={() => setConfirmDiscard(true)}>
          {tx("放棄未保存的修改", "Discard unsaved changes")}
        </button>}
        <button type="button" className="s-btn s-primary" disabled={!canSave} onClick={onSave}>
          <LockKeyhole size={16} aria-hidden="true"/>{tx("保存私人簡報", "Save private brief")}
        </button>
      </div>
    </footer>
  </section>;
}
