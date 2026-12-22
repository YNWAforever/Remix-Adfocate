import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { editRequest } from "@/lib/studio/selectionRewrite";
import { Check, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useStudioText } from "./StudioPrimitives";
import { revisionInstructions, revisionOptions, revisionRequest, type Revision } from "@/lib/studio/revision";

export function RefineReply({ onAdd, text, onRegenerate }: {
  onAdd: (request: string) => boolean;
  text: string;
  onRegenerate?: (request: string) => void;
}) {
  const {lang} = useI18n();
  const tx = useStudioText();
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const id = useId();
  const [selected, setSelected] = useState<Revision[] | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const [custom,setCustom] = useState("");
  const [pending,setPending] = useState(false);
  const [failed,setFailed] = useState(false);
  const generation = useRef(0);
  const instructions = [revisionInstructions(selected ?? [], tx), custom.trim()].filter(Boolean).join(tx("。", ". "));
  const request = instructions ? revisionRequest(selected ?? [], tx, custom) : "";

  useEffect(() => () => { generation.current++; }, [text]);

  async function regenerate() {
    if (!onRegenerate || !instructions || pending) return;
    const token = ++generation.current;
    setPending(true);
    setFailed(false);
    try {
      const message = await editRequest(text, 0, {start:0, end:text.length}, instructions, lang === "en", "regenerate");
      if (token !== generation.current) return;
      setPending(false);
      setSelected(null);
      setCustom("");
      onRegenerate(message);
    } catch {
      if (token !== generation.current) return;
      setPending(false);
      setFailed(true);
    }
  }

  function close() {
    generation.current++;
    setPending(false);
    setFailed(false);
    setCustom("");
    setSelected(null);
    setTooLong(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    group.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected, tooLong]);

  function dismiss(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || !selected || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    close();
  }

  return <>
    <button ref={trigger} type="button" onKeyDown={dismiss} className="cs-quiet" aria-expanded={selected !== null}
      aria-controls={selected ? id : undefined} onClick={() => selected ? close() : setSelected([])}>
      <SlidersHorizontal aria-hidden="true"/>{tx("調整回覆", "Refine")}
    </button>
    {selected && <div ref={group} className="cs-refine" role="group" id={id}
      aria-label={tx("調整選項", "Refinement options")}>
      <div className="cs-refine-options">
        {revisionOptions.map(({key, label}) => {
          const picked = selected.includes(key);
          return <button type="button" className="cs-chip" disabled={pending} key={key} onKeyDown={dismiss} aria-pressed={picked} onClick={() => {
            setTooLong(false);
            setSelected(picked ? selected.filter(item => item !== key) : [...selected, key]);
          }}>
            {picked && <Check aria-hidden="true"/>}{tx(label[0], label[1])}
          </button>;
        })}
      </div>
      <label className="cs-refine-instruction">
        {tx("改寫指示", "Custom instructions")}
        <textarea rows={2} maxLength={360} disabled={pending} value={custom} onKeyDown={dismiss}
          placeholder={tx("例如：保留開場，改用三個重點列出", "Keep the opening and use three bullet points")}
          onChange={event => {
            setCustom(event.target.value);
            setTooLong(false);
            setFailed(false);
          }}/>
      </label>
      {failed && <p role="alert">{tx("未能準備新版本，指示已保留。", "Couldn’t prepare a new version. Your instructions are still here.")}</p>}
      {tooLong && <p role="alert">{tx("請先縮短草稿。原文已保留。", "Shorten your draft first. Your text is unchanged.")}</p>}
      <div className="cs-refine-actions">
        <button type="button" className="cs-quiet" onKeyDown={dismiss} onClick={close}>
          <X aria-hidden="true"/>{tx("取消", "Cancel")}
        </button>
        <button type="button" className={onRegenerate ? "cs-action" : "cs-action cs-primary"} onKeyDown={dismiss} disabled={!request || pending} onClick={() => {
          if (!onAdd(request)) { setTooLong(true); return; }
          setTooLong(false);
          setSelected(null);
          setCustom("");
          setFailed(false);
        }}>{tx("加入草稿", "Add to draft")}</button>
        {onRegenerate && <button type="button" className="cs-action cs-primary" onKeyDown={dismiss}
          disabled={!instructions || pending} onClick={() => void regenerate()}>
          <RotateCcw aria-hidden="true"/>{tx("重新生成", "Regenerate")}
        </button>}
      </div>
    </div>}
  </>;
}
