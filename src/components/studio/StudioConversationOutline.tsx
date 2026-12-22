import { ArrowUpRight } from "lucide-react";
import { conversationOutline } from "@/lib/studio/conversationOutline";
import type { StudioMessage } from "@/lib/studio/types";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./conversation-outline.css";

export function StudioConversationOutline({ messages, onJump, onClose }: {
  messages: readonly StudioMessage[];
  onJump: (id: string) => void;
  onClose: () => void;
}) {
  const tx = useStudioText();
  const items = conversationOutline(messages);
  return <StudioDialog className="cs-outline" title={tx("對話大綱", "Conversation outline")} onClose={onClose}>
    <p className="cs-outline-count" role="status">{items.length
      ? tx(`共 ${items.length} 則你的訊息`, `${items.length} of your messages`)
      : tx("這段對話尚未有你的訊息。", "No messages from you in this chat yet.")}</p>
    {items.length > 0
      ? <ol className="cs-outline-list">
          {items.map(item => <li key={item.id}>
            <button type="button" onClick={() => onJump(item.id)}
              aria-label={tx(`前往訊息 ${item.number}：${item.excerpt}`, `Go to message ${item.number}: ${item.excerpt}`)}>
              <span className="cs-outline-number" aria-hidden="true">{item.number}</span>
              <span className="cs-outline-text">{item.excerpt}</span>
              <ArrowUpRight aria-hidden="true"/>
            </button>
          </li>)}
        </ol>
      : null}
  </StudioDialog>;
}
