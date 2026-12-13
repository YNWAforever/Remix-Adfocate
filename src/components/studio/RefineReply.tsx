import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, SlidersHorizontal, X } from "lucide-react";
import { useStudioText } from "./StudioPrimitives";
import { revisionOptions, revisionRequest, type Revision } from "@/lib/studio/revision";

export function RefineReply({ onAdd }: { onAdd: (request: string) => boolean }) {
  const tx = useStudioText();
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const id = useId();
  const [selected, setSelected] = useState<Revision[] | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const request = selected?.length ? revisionRequest(selected, tx) : "";

  function close() {
    setSelected(null);
    setTooLong(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    group.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected, tooLong]);

  function dismiss(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || !selected) return;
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
          return <button type="button" className="cs-chip" key={key} onKeyDown={dismiss} aria-pressed={picked} onClick={() => {
            setTooLong(false);
            setSelected(picked ? selected.filter(item => item !== key) : [...selected, key]);
          }}>
            {picked && <Check aria-hidden="true"/>}{tx(label[0], label[1])}
          </button>;
        })}
      </div>
      {request && <p>{request}</p>}
      {tooLong && <p role="alert">{tx("請先縮短草稿。原文已保留。", "Shorten your draft first. Your text is unchanged.")}</p>}
      <div className="cs-refine-actions">
        <button type="button" className="cs-quiet" onKeyDown={dismiss} onClick={close}>
          <X aria-hidden="true"/>{tx("取消", "Cancel")}
        </button>
        <button type="button" className="cs-action cs-primary" onKeyDown={dismiss} disabled={!request} onClick={() => {
          if (!onAdd(request)) { setTooLong(true); return; }
          setTooLong(false);
          setSelected(null);
        }}>{tx("加入草稿", "Add to draft")}</button>
      </div>
    </div>}
  </>;
}
