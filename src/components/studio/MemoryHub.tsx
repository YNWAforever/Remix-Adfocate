import { useEffect, useRef, useState } from "react";
import { Brain, PauseCircle, Pencil, Play, Plus, Save, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { memoryCategories, memoryCategoryNames, type MemoryCategory, type StudioMemory } from "@/lib/studio/memory";
import { MAX_MEMORIES, MEMORY_LENGTH } from "@/lib/studio/brand";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import type { MemoryHubController } from "./useMemoryHub";
import "./memory-hub.css";

type Editing = {
  id: string | null;
  requestId: string;
  expectedRevision: number;
  text: string;
  category: MemoryCategory;
  initialText: string;
  initialCategory: MemoryCategory;
  saving: boolean;
  error: string;
};

export function MemoryHub({ brandName, enabled, hub, onToggleEnabled, onClose }: {
  brandName: string;
  enabled: boolean;
  hub: MemoryHubController;
  onToggleEnabled: (enabled: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [togglePending, setTogglePending] = useState(false);
  const [toggleError, setToggleError] = useState("");
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const editKey = editing ? editing.id ?? "new" : null;
  const active = hub.memories.filter(memory => memory.status === "active");
  const paused = hub.memories.filter(memory => memory.status === "paused");
  const activeCount = active.length;
  const pausedCount = paused.length;
  const atLimit = hub.memories.length >= MAX_MEMORIES;
  const category = (value: MemoryCategory) => tx(...memoryCategoryNames[value]);
  const date = (value: string) => new Intl.DateTimeFormat(lang === "en" ? "en-HK" : "zh-HK", {
    day: "numeric", month: "short", timeZone: "Asia/Hong_Kong",
  }).format(new Date(value));
  const origin = (memory: StudioMemory) => {
    const label = memory.sourceKind === "chat"
      ? tx("對話建議", "Suggested in chat")
      : memory.sourceKind === "migrated"
        ? tx("由舊設定匯入", "Imported from settings")
        : tx("由你新增", "Added by you");
    return `${label} · ${date(memory.updatedAt)}`;
  };

  useEffect(() => {
    if (editKey) editorRef.current?.focus();
  }, [editKey]);

  function requestClose() {
    if (togglePending) return;
    if (editing && (editing.text !== editing.initialText || editing.category !== editing.initialCategory)) {
      setEditing(current => current ? { ...current, error: tx("請先儲存或取消修改。", "Save or cancel your edit first.") } : current);
      return;
    }
    if (confirmRemove) setConfirmRemove(null);
    onClose();
  }

  function startAdd() {
    if (hub.loading || atLimit || editing || busyId) return;
    setActionError("");
    setConfirmRemove(null);
    setEditing({
      id: null, requestId: crypto.randomUUID(), expectedRevision: 0,
      text: "", category: "preference", initialText: "", initialCategory: "preference",
      saving: false, error: "",
    });
  }

  function startEdit(memory: StudioMemory) {
    if (editing || busyId) return;
    setActionError("");
    setConfirmRemove(null);
    setEditing({
      id: memory.id, requestId: "", expectedRevision: memory.revision,
      text: memory.text, category: memory.category, initialText: memory.text, initialCategory: memory.category,
      saving: false, error: "",
    });
  }

  function errorMessage(error: unknown, fallback: string) {
    if (error instanceof ApiError) {
      if (error.code === "STALE_MEMORY") {
        return tx("這則記憶已在別處更新，清單已重新載入。請查看最新內容再試。",
          "This memory changed elsewhere. The latest list is reloaded; review it before trying again.");
      }
      if (error.code === "DUPLICATE_MEMORY") return tx("已有相同的記憶。", "That memory already exists.");
      if (error.code === "MEMORY_LIMIT") return tx(`每品牌最多可保存 ${MAX_MEMORIES} 則記憶。`, `Each brand can save up to ${MAX_MEMORIES} memories.`);
      if (error.code === "INVALID_MEMORY") return tx(`記憶內容需為 1 至 ${MEMORY_LENGTH} 個字。`, `Memory text must be 1 to ${MEMORY_LENGTH} characters.`);
    }
    return fallback;
  }

  async function saveEdit() {
    if (!editing || editing.saving) return;
    const text = editing.text.trim();
    if (!text) {
      setEditing(current => current ? { ...current, error: tx("請輸入記憶內容。", "Enter a memory first.") } : current);
      return;
    }
    if (text.length > MEMORY_LENGTH) {
      setEditing(current => current ? { ...current, error: tx(`記憶最多 ${MEMORY_LENGTH} 個字。`, `Memories can be up to ${MEMORY_LENGTH} characters.`) } : current);
      return;
    }
    setEditing(current => current ? { ...current, saving: true, error: "" } : current);
    setActionError("");
    try {
      if (editing.id) {
        await hub.update(editing.id, {
          expectedRevision: editing.expectedRevision,
          text,
          category: editing.category,
        });
      } else {
        await hub.create({
          requestId: editing.requestId,
          text,
          category: editing.category,
          sourceKind: "manual",
        });
      }
      setEditing(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "STALE_MEMORY") await hub.refresh();
      const message = errorMessage(error, tx("未能儲存記憶，請再試一次。", "Could not save this memory. Please try again."));
      setEditing(current => current ? { ...current, saving: false, error: message } : current);
    }
  }

  async function changeStatus(memory: StudioMemory) {
    if (busyId || editing) return;
    setBusyId(memory.id);
    setActionError("");
    try {
      await hub.setStatus(memory.id, {
        expectedRevision: memory.revision,
        status: memory.status === "active" ? "paused" : "active",
      });
      setConfirmRemove(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "STALE_MEMORY") await hub.refresh();
      setActionError(errorMessage(error, tx("未能更新記憶狀態，請再試一次。", "Could not update this memory. Please try again.")));
    } finally {
      setBusyId(null);
    }
  }

  async function removeMemory(memory: StudioMemory) {
    if (busyId || editing) return;
    setBusyId(memory.id);
    setActionError("");
    try {
      await hub.remove(memory.id);
      setConfirmRemove(null);
    } catch (error) {
      setActionError(errorMessage(error, tx("未能移除記憶，請再試一次。", "Could not remove this memory. Please try again.")));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleEnabled(next: boolean) {
    if (togglePending) return;
    setTogglePending(true);
    setToggleError("");
    try {
      await onToggleEnabled(next);
    } catch {
      setToggleError(tx("未能更新記憶開關，請再試一次。", "Could not update the memory switch. Please try again."));
    } finally {
      setTogglePending(false);
    }
  }

  function editor() {
    if (!editing) return null;
    return <form className="cs-memory-editor" onSubmit={event => { event.preventDefault(); void saveEdit(); }}>
      <label>{tx("記憶內容", "Memory text")}
        <textarea ref={editorRef} rows={3} maxLength={MEMORY_LENGTH} value={editing.text} disabled={editing.saving}
          onChange={event => setEditing(current => current ? { ...current, text: event.target.value, error: "" } : current)}/>
      </label>
      <div className="cs-memory-editor-meta">
        <label>{tx("分類", "Category")}
          <select value={editing.category} disabled={editing.saving}
            onChange={event => setEditing(current => current ? { ...current, category: event.target.value as MemoryCategory } : current)}>
            {memoryCategories.map(value => <option key={value} value={value}>{category(value)}</option>)}
          </select>
        </label>
        <small>{editing.text.length} / {MEMORY_LENGTH}</small>
      </div>
      {editing.error && <p role="alert">{editing.error}</p>}
      <div className="cs-memory-editor-actions">
        <button type="button" className="s-btn" disabled={editing.saving} onClick={() => setEditing(null)}>{tx("取消", "Cancel")}</button>
        <button type="submit" className="s-btn s-primary" disabled={editing.saving}>
          <Save size={15} aria-hidden="true"/>{editing.saving ? tx("儲存中…", "Saving…") : tx("儲存記憶", "Save memory")}
        </button>
      </div>
    </form>;
  }

  function card(memory: StudioMemory) {
    const editingThis = editing?.id === memory.id;
    const isBusy = busyId === memory.id;
    return <article className="cs-memory-card" key={memory.id}>
      <div className="cs-memory-card-top">
        <span className="s-tag ghost">{category(memory.category)}</span>
        <small>{origin(memory)}</small>
      </div>
      {editingThis && editing ? editor() : <p className="cs-memory-text">{memory.text}</p>}
      {!editingThis && confirmRemove === memory.id && <div className="cs-memory-confirm" role="alert">
        <p>{tx("移除這則記憶？將來的回覆不再使用它，原有對話會保留。", "Remove this memory? Future replies will stop using it; earlier chats stay.")}</p>
        <div>
          <button type="button" className="s-btn" disabled={isBusy} onClick={() => setConfirmRemove(null)}>{tx("保留", "Keep")}</button>
          <button type="button" className="s-btn cs-memory-remove" disabled={isBusy} onClick={() => void removeMemory(memory)}>
            <Trash2 size={15} aria-hidden="true"/>{isBusy ? tx("移除中…", "Removing…") : tx("移除記憶", "Remove memory")}
          </button>
        </div>
      </div>}
      {!editingThis && !confirmRemove && <div className="cs-memory-actions">
        <button type="button" disabled={Boolean(busyId) || Boolean(editing)} onClick={() => void changeStatus(memory)}>
          {memory.status === "active" ? <PauseCircle aria-hidden="true"/> : <Play aria-hidden="true"/>}
          {isBusy
            ? tx("更新中…", "Updating…")
            : memory.status === "active" ? tx("暫停", "Pause") : tx("恢復", "Resume")}
        </button>
        <button type="button" disabled={Boolean(busyId) || Boolean(editing)} onClick={() => startEdit(memory)}>
          <Pencil aria-hidden="true"/>{tx("編輯", "Edit")}
        </button>
        <button type="button" className="cs-memory-remove" disabled={Boolean(busyId) || Boolean(editing)} onClick={() => setConfirmRemove(memory.id)}>
          <Trash2 aria-hidden="true"/>{tx("移除", "Remove")}
        </button>
      </div>}
    </article>;
  }

  return <StudioDialog title={tx("品牌記憶", "Brand memory")} onClose={requestClose} className="cs-memory-hub">
    <div className="cs-form-scroll cs-memory-hub-body">
      <div className="cs-memory-brand-row">
        <div>
          <strong>{brandName || tx("我的品牌", "My brand")}</strong>
          <small>{pausedCount
            ? tx(`${activeCount} 則使用中 · ${pausedCount} 則已暫停`, `${activeCount} active · ${pausedCount} paused`)
            : tx(`${activeCount} 則使用中`, `${activeCount} active`)}</small>
        </div>
        <label className="cs-switch">
          <input type="checkbox" checked={enabled} disabled={togglePending}
            onChange={event => void toggleEnabled(event.target.checked)}/>
          {tx("在對話中使用", "Use in chats")}
        </label>
      </div>
      {!enabled && <div className="cs-memory-off" role="status">
        <PauseCircle aria-hidden="true"/>
        <span>{tx("記憶已暫停。新回覆不會使用這些內容，既有對話不受影響。", "Memory is off. New replies will not use these memories; earlier chats stay unchanged.")}</span>
      </div>}
      {toggleError && <p className="cs-memory-error" role="alert">{toggleError}</p>}
      {actionError && <p className="cs-memory-error" role="alert">{actionError}</p>}
      {hub.error && !hub.memories.length
        ? <div className="cs-memory-empty" role="alert">
            <Brain aria-hidden="true"/>
            <p>{tx("暫時未能載入品牌記憶。", "Brand memories are unavailable right now.")}</p>
            <button type="button" className="s-btn" onClick={() => void hub.refresh()}>{tx("再試一次", "Try again")}</button>
          </div>
        : <>
            <div className="cs-memory-section-head">
              <h3>{tx("使用中", "Active")} <span>{activeCount}</span></h3>
              <button type="button" className="cs-memory-add" disabled={hub.loading || atLimit || Boolean(editing) || Boolean(busyId)} onClick={startAdd}>
                <Plus aria-hidden="true"/>{tx("新增記憶", "Add memory")}
              </button>
            </div>
            {editing && editing.id === null && <article className="cs-memory-card cs-memory-new">
              <div className="cs-memory-card-top">
                <span className="s-tag ghost">{tx("新記憶", "New memory")}</span>
              </div>
              {editor()}
            </article>}
            {hub.loading && !hub.memories.length && <p className="cs-memory-loading" role="status">{tx("正在載入記憶…", "Loading memories…")}</p>}
            {!hub.loading && !hub.memories.length && !editing && <div className="cs-memory-empty">
              <Brain aria-hidden="true"/>
              <p>{tx("還沒有品牌記憶。可以在對話中告訴助理一個長久偏好，或直接新增一則。", "No brand memories yet. Tell the assistant a lasting preference in chat, or add one here.")}</p>
            </div>}
            {!hub.loading && active.length === 0 && hub.memories.length > 0 && !editing &&
              <p className="cs-memory-empty-line">{tx("目前沒有使用中的記憶。", "There are no active memories right now.")}</p>}
            {active.map(card)}
            {pausedCount > 0 && <div className="cs-memory-paused">
              <h3>{tx("已暫停", "Paused")} <span>{pausedCount}</span></h3>
              {paused.map(card)}
            </div>}
            {atLimit && <p className="cs-memory-limit">{tx(`已達 ${MAX_MEMORIES} 則記憶上限。移除一則後才可新增。`, `The ${MAX_MEMORIES}-memory limit is reached. Remove one before adding another.`)}</p>}
          </>}
    </div>
  </StudioDialog>;
}
