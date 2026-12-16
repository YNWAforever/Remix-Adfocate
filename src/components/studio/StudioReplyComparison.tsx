import { forwardRef, useRef, useState } from "react";
import { Check, Columns2, Copy, FilePenLine } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { replySections } from "@/lib/studio/revision";
import type { StudioMessage } from "@/lib/studio/types";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./reply-comparison.css";

export const ReplyText = forwardRef<HTMLDivElement, { text: string }>(function ReplyText({ text }, ref) {
  return <div ref={ref} className="cs-markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}
      skipHtml disallowedElements={["img"]} components={{
        a: ({ href, children }) => href?.startsWith("https://")
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      }}>{text}</ReactMarkdown>
  </div>;
});

/** Copy what the creator can read, without Markdown markers or hidden unsafe output. */
export function renderedReplyText(root: HTMLElement | null, fallback: string): string {
  if (!root) return fallback;
  let output = "";
  const lineBreaks = () => output.match(/\n*$/)?.[0].length ?? 0;
  const ensureBreak = (count: number) => {
    output = output.replace(/[ \t]+$/u, "");
    if (output && lineBreaks() < count) output += "\n".repeat(count - lineBreaks());
  };
  const trimBreaksTo = (count: number) => {
    output = output.replace(/[ \t\n]+$/u, "");
    if (output) output += "\n".repeat(count);
  };
  function visit(node: Node, listDepth = 0) {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/[ \t\r\n\f]+/gu, " ");
      if (/^ +$/u.test(text)) {
        if (output && !/[\n ]$/u.test(output)) output += " ";
      } else {
        output += text;
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    const tag = element.tagName;
    if (tag === "BR") { output += "\n"; return; }
    if (tag === "HR") { ensureBreak(2); return; }
    if (tag === "PRE") {
      ensureBreak(2);
      output += (element.textContent ?? "").replace(/^\n+|\n+$/gu, "");
      ensureBreak(2);
      return;
    }
    if (tag === "LI") {
      const parent = element.parentElement;
      const ordered = parent?.tagName === "OL";
      const siblings = parent ? Array.from(parent.children) : [element];
      if (siblings[0] === element) ensureBreak(2); else trimBreaksTo(1);
      const marker = ordered ? `${siblings.indexOf(element) + 1}. ` : "• ";
      output += "  ".repeat(listDepth) + marker;
      for (const child of element.childNodes) visit(child, listDepth + 1);
      ensureBreak(1);
      return;
    }
    if (tag === "TR") {
      ensureBreak(1);
      Array.from(element.children).forEach((cell, index) => {
        if (index) output += " | ";
        for (const child of cell.childNodes) visit(child, listDepth);
      });
      ensureBreak(1);
      return;
    }
    for (const child of element.childNodes) visit(child, listDepth);
    if (/^(P|DIV|SECTION|ARTICLE|BLOCKQUOTE|UL|OL|TABLE|H[1-6])$/u.test(tag)) ensureBreak(2);
  }
  visit(root);
  return output
    .split("\n").map(line => line.replace(/[ \t]+$/u, "")).join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/^\n+|\n+$/gu, "");
}

export function CopyReply({ text, label }: { text: string | (() => string); label?: string }) {
  const tx = useStudioText();
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  return <button type="button" className="cs-quiet" aria-label={label} onClick={async () => {
    try { await navigator.clipboard.writeText(typeof text === "function" ? text() : text); setCopied("done"); }
    catch { setCopied("failed"); }
  }}>
    {copied === "done" ? <Check aria-hidden="true"/> : <Copy aria-hidden="true"/>}
    <span aria-live="polite">{copied === "done" ? tx("已複製", "Copied")
      : copied === "failed" ? tx("請手動複製", "Copy manually") : tx("複製", "Copy")}</span>
  </button>;
}

const ScrollableReply = forwardRef<HTMLDivElement, {label: string; text: string}>(function ScrollableReply({label, text}, ref) {
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Each separate scroll area needs keyboard access even in browsers that skip overflow containers.
  return <div ref={ref} className="cs-version-content" tabIndex={0} role="region" aria-label={label}>
    <ReplyText text={text}/>
  </div>;
});

type EditBrief = (text: string) => void;

export function BriefAction({ text, onDraft, version }: {
  text: string; onDraft: EditBrief; version?: string;
}) {
  const tx = useStudioText();
  const label = version
    ? tx(`用${version}編輯簡報`, `Edit ${version.toLowerCase()} as a brief`)
    : tx("編輯成簡報", "Edit as brief");
  if (!replySections(text)) {
    return <small className="cs-brief-unavailable">{tx("內容過長，無法轉為簡報", "Too long for a brief")}</small>;
  }
  return <button type="button" className={version ? "cs-action cs-version-edit" : "cs-quiet"}
    aria-label={label} onClick={() => onDraft(text)}>
    <FilePenLine aria-hidden="true"/>{tx("編輯成簡報", "Edit as brief")}
  </button>;
}

export function CompareReplies({ earlier, latest, onDraft }: {
  earlier: StudioMessage[]; latest: StudioMessage; onDraft?: EditBrief;
}) {
  const tx = useStudioText();
  const trigger = useRef<HTMLButtonElement>(null);
  const earlierText = useRef<HTMLDivElement>(null);
  const latestText = useRef<HTMLDivElement>(null);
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
            <CopyReply key={current.id} text={() => renderedReplyText(earlierText.current, current.content)} label={current.id === earlier[0].id
              ? tx("複製原版", "Copy original") : tx("複製較早版本", "Copy earlier version")}/>
          </div>
          <ScrollableReply ref={earlierText} key={current.id} label={tx("較早版本內容", "Earlier reply text")} text={current.content}/>
          {onDraft && <BriefAction text={current.content} onDraft={onDraft} version={label(earlier.indexOf(current))}/>}
        </section>
        <section className="cs-version cs-latest" aria-label={tx("最新版本", "Latest version")}>
          <div className="cs-version-actions">
            <strong>{tx("最新版", "Latest")}</strong>
            <CopyReply text={() => renderedReplyText(latestText.current, latest.content)} label={tx("複製最新版", "Copy latest")}/>
          </div>
          <ScrollableReply ref={latestText} label={tx("最新版內容", "Latest reply text")} text={latest.content}/>
          {onDraft && <BriefAction text={latest.content} onDraft={onDraft} version={tx("最新版", "Latest")}/>}
        </section>
      </div>
    </StudioDialog>}
  </>;
}
