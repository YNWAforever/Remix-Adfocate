import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { ChevronDown, LockKeyhole, PanelRightClose } from "lucide-react";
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
  children: ReactNode;
};

export function BriefWorkspace({ split, heading, position, status, feedback, confirmCopy,
  count, canSave, onSave, onCollapse, children }: Props) {
  const tx = useStudioText();
  const pane = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const Collapse = split ? PanelRightClose : ChevronDown;
  const label = tx("收起簡報", "Collapse brief");

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    el.scrollTop = position.current;
    return () => { position.current = el.scrollTop; };
  }, [position]);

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
      <button type="button" className="cs-icon" aria-label={label} title={label} onClick={onCollapse}>
        <Collapse aria-hidden="true"/>
      </button>
    </header>
    <div className="cs-brief-body" ref={body}>
      <div className="cs-brief-content">{children}</div>
    </div>
    <footer className="cs-brief-footer">
      {confirmCopy || (feedback && <div className="cs-brief-feedback" role="status">{feedback}</div>)}
      <div className="cs-brief-actions">
        <span>{tx(`${count} 個段落`, count === 1 ? "1 section" : `${count} sections`)}</span>
        <button type="button" className="s-btn s-primary" disabled={!canSave} onClick={onSave}>
          <LockKeyhole size={16} aria-hidden="true"/>{tx("保存私人簡報", "Save private brief")}
        </button>
      </div>
    </footer>
  </section>;
}
