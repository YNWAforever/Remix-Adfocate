import { useRef, useState } from "react";
import { Check, Columns2, Copy } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import type { StudioMessage } from "@/lib/studio/types";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./reply-comparison.css";

export function ReplyText({ text }: { text: string }) {
  return <div className="cs-markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}
      skipHtml disallowedElements={["img"]} components={{
        a: ({ href, children }) => href?.startsWith("https://")
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      }}>{text}</ReactMarkdown>
  </div>;
}

export function CopyReply({ text, label }: { text: string; label?: string }) {
  const tx = useStudioText();
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  return <button type="button" className="cs-quiet" aria-label={label} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setCopied("done"); }
    catch { setCopied("failed"); }
  }}>
    {copied === "done" ? <Check aria-hidden="true"/> : <Copy aria-hidden="true"/>}
    <span aria-live="polite">{copied === "done" ? tx("已複製", "Copied")
      : copied === "failed" ? tx("請手動複製", "Copy manually") : tx("複製", "Copy")}</span>
  </button>;
}

function ScrollableReply({label, text}: {label: string; text: string}) {
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Each separate scroll area needs keyboard access even in browsers that skip overflow containers.
  return <div className="cs-version-content" tabIndex={0} role="region" aria-label={label}>
    <ReplyText text={text}/>
  </div>;
}

export function CompareReplies({ earlier, latest }: { earlier: StudioMessage[]; latest: StudioMessage }) {
  const tx = useStudioText();
  const trigger = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  function close() {
    setSelected(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  const previous = earlier.at(-1);
  if (!previous) return null;
  const current = earlier.find(message => message.id === selected);
  const label = (index: number) => index === 0 ? tx("原版", "Original") : tx(`修訂版 ${index}`, `Revision ${index}`);

  return <>
    <button ref={trigger} type="button" className="cs-quiet" aria-haspopup="dialog" onClick={() => setSelected(previous.id)}>
      <Columns2 aria-hidden="true"/>{tx("比較版本", "Compare")}
    </button>
    {current && <StudioDialog title={tx("比較回覆", "Compare replies")} className="cs-compare" onClose={close}>
      <div className="cs-compare-grid">
        <section className="cs-version" aria-label={tx("較早版本", "Earlier version")}>
          <div className="cs-version-actions">
            {earlier.length > 1
              ? <select aria-label={tx("選擇比較版本", "Compare with")} value={current.id} onChange={event => setSelected(event.target.value)}>
                  {earlier.map((message, index) => <option key={message.id} value={message.id}>{label(index)}</option>)}
                </select>
              : <strong>{label(0)}</strong>}
            <CopyReply key={current.id} text={current.content} label={current.id === earlier[0].id
              ? tx("複製原版", "Copy original") : tx("複製較早版本", "Copy earlier version")}/>
          </div>
          <ScrollableReply key={current.id} label={tx("較早版本內容", "Earlier reply text")} text={current.content}/>
        </section>
        <section className="cs-version cs-latest" aria-label={tx("最新版本", "Latest version")}>
          <div className="cs-version-actions">
            <strong>{tx("最新版", "Latest")}</strong>
            <CopyReply text={latest.content} label={tx("複製最新版", "Copy latest")}/>
          </div>
          <ScrollableReply label={tx("最新版內容", "Latest reply text")} text={latest.content}/>
        </section>
      </div>
    </StudioDialog>}
  </>;
}
