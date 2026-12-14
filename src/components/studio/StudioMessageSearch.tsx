import { useEffect, useRef, useState } from "react";
import { visibleRequest } from "@/lib/studio/selectionRewrite";
import { ArrowUpRight, Search } from "lucide-react";
import type { StudioMessage } from "@/lib/studio/types";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./message-search.css";

type Speaker = "all" | StudioMessage["role"];

// Preview common assistant formatting as plain text. Creator input stays literal.
function previewText(message: StudioMessage) {
  if (message.role === "user") return visibleRequest(message.content);
  return message.content
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/^\s*[-*] +/gm, "• ")
    .replace(/\s+/g, " ").trim();
}

function excerpt(text: string, index: number, size: number) {
  // Keep the match visible even when the reply starts with several paragraphs.
  const from = Math.max(0, index - 45);
  const to = Math.min(text.length, Math.max(from + 135, index + size + 30));
  return <>
    {from > 0 && "…"}{text.slice(from, index)}
    {size > 0 && <mark>{text.slice(index, index + size)}</mark>}
    {text.slice(index + size, to)}{to < text.length && "…"}
  </>;
}

export function StudioMessageSearch({ messages, onJump, onClose }: {
  messages: readonly StudioMessage[];
  onJump: (id: string) => void;
  onClose: () => void;
}) {
  const tx = useStudioText();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [speaker, setSpeaker] = useState<Speaker>("all");
  useEffect(() => { field.current?.focus(); }, []);

  const labels = {
    all: tx("全部", "All"),
    user: tx("我的訊息", "You"),
    assistant: tx("助理回覆", "Assistant"),
  };
  const term = query.trim();
  // Escape punctuation so a fragment of a caption or a URL is a literal search.
  const match = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
  const results = messages.flatMap(message => {
    if (speaker !== "all" && message.role !== speaker) return [];
    const text = previewText(message);
    const index = text.search(match);
    return index < 0 ? [] : [{message, index, text}];
  }).reverse();

  return <StudioDialog className="cs-find" title={tx("搜尋這段對話", "Find in chat")} onClose={onClose}>
    <div className="cs-find-options">
      <label className="hub-search">
        <Search aria-hidden="true"/>
        <input type="search" ref={field} value={query} maxLength={256}
          aria-label={tx("搜尋訊息", "Search messages")}
          placeholder={tx("輸入關鍵字", "Search messages")}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229 && results.length) {
              event.preventDefault();
              onJump(results[0].message.id);
            }
          }}/>
      </label>
      <div className="cs-find-filters" role="group" aria-label={tx("訊息來源", "Filter by speaker")}>
        {(["all", "user", "assistant"] as const).map(role =>
          <button type="button" key={role} className="cs-quiet" aria-pressed={speaker === role}
            onClick={() => setSpeaker(role)}>{labels[role]}</button>)}
      </div>
    </div>
    <p className="cs-find-count" role="status">{results.length
      ? tx(`共 ${results.length} 則訊息`, results.length === 1 ? "1 message" : `${results.length} messages`)
      : tx("沒有符合的訊息", "No matching messages")}</p>
    {results.length > 0 && <ol key={speaker + ":" + term}>
      {results.map(({message, index, text}) => <li key={message.id}>
        <button type="button" onClick={() => onJump(message.id)}>
          <strong>{labels[message.role]}</strong>
          <span>{excerpt(text, index, term.length)}</span>
          <ArrowUpRight aria-hidden="true"/>
        </button>
      </li>)}
    </ol>}
  </StudioDialog>;
}
