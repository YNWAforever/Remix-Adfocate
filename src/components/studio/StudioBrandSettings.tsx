import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Brain, Check, Plus, Store, Trash2, X } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { brandFields, MAX_MEMORIES, MEMORY_LENGTH, recordSuggestionReview, type BrandProfile, type StudioBrand } from "@/lib/studio/brand";
import { useStudioText } from "./StudioPrimitives";
import { useStudioReview } from "@/lib/studio/review";

export function StudioDialog({ title, onClose, onBack, children, className = "", closeDisabled = false, dismissible = true }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
  onBack?: () => void; closeDisabled?: boolean;
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const tx = useStudioText();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { if (typeof dialog.close === "function") dialog.close(); };
  }, []);
  return <dialog ref={ref} className={`cs-dialog ${className}`} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!closeDisabled && dismissible) onClose(); }}>
    <div>
      <header>{onBack && <button type="button" className="cs-icon" aria-label={tx("返回", "Back")} onClick={onBack}><ArrowLeft/></button>}
        <h2>{title}</h2>{dismissible && <button type="button" className="cs-icon" aria-label={tx("關閉", "Close")} disabled={closeDisabled} onClick={onClose}><X/></button>}</header>
      {children}
    </div>
  </dialog>;
}

export function StudioBrandSettings({ brand, adding, memory, messageId, openMemory, memoryHub, onSaved, onClose, onLoginRequired }: {
  openMemory?: boolean;
  memory?: string;
  messageId?: string;
  memoryHub?: { activeCount: number; enabled: boolean; onOpen: () => void };
  brand: StudioBrand; adding: boolean; onSaved: (brand: StudioBrand) => void;
  onClose: () => void; onLoginRequired: () => void;
}) {
  const tx = useStudioText();
  const [tab, setTab] = useState<"brand" | "memory">(openMemory || memory !== undefined ? "memory" : "brand");
  const client = useQueryClient();
  const request = useStudioReview()?.request ?? apiFetch;
  const [draft, setDraft] = useState(() => memory === undefined ? brand.profile :
    { ...brand.profile, memories: [memory, ...brand.profile.memories] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft !== brand.profile;
  const names = {
    name: [tx("品牌名稱", "Brand name"), tx("例如，小島咖啡", "e.g. Island Coffee")],
    business: [tx("產品或服務", "Product or service"), tx("旺角咖啡店，主打自家烘焙", "A coffee shop that roasts its own beans")],
    audience: [tx("目標受眾", "Audience"), tx("喜歡手沖的香港上班族", "Hong Kong office workers who make pour-over coffee")],
    voice: [tx("品牌語氣", "Voice"), tx("像朋友聊天，用廣東話，少用感嘆號", "Warm and direct, with short sentences")],
    visual: [tx("視覺風格", "Visual style"), tx("自然光、暖色、留白", "Natural light, warm colours, white space")],
    platforms: [tx("平台和格式", "Platforms and formats"), "Instagram Reels · 9:16"],
    guidelines: [tx("其他要求", "Guidelines"), tx("避免誇大功效，清楚標示合作", "Avoid exaggerated claims and disclose sponsorships")],
  };
  const change = (patch: Partial<BrandProfile>) => setDraft(current => ({ ...current, ...patch }));
  function close() {
    if (!saving && (!dirty || window.confirm(tx("放棄未儲存的修改？", "Discard unsaved changes?")))) onClose();
  }
  async function save() {
    if (saving) return;
    setError(""); setSaving(true);
    try {
      const profile = { ...draft, memories: draft.memories.filter(m => m.trim()) };
      const result = await request<StudioBrand>("/studio/brands", { method: "PUT", body: JSON.stringify({
        ...brand, profile: messageId ? recordSuggestionReview(profile, messageId) : profile,
      }) });
      onSaved(result);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onLoginRequired(); return; }
      if (e instanceof ApiError && e.code === "STALE_BRAND") void client.invalidateQueries({ queryKey: ["studio", "brands"] });
      setError(e instanceof ApiError && e.code === "STALE_BRAND"
        ? tx("品牌已在別處更新。請先複製修改，再重新開啟設定。", "This brand changed elsewhere. Copy your edits and reopen settings.")
        : e instanceof ApiError && e.code === "BRAND_LIMIT"
          ? tx("已達 20 個額外品牌的上限。", "You can have up to 20 additional brands.")
          : tx("未能儲存，請再試一次。", "Could not save. Please try again."));
    } finally { setSaving(false); }
  }
  return <StudioDialog title={adding ? tx("新增品牌", "Add brand") : tx("設定 · 我的品牌", "Settings · My brand")} onClose={close}>
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <nav>
        <button type="button" aria-pressed={tab === "brand"} onClick={() => setTab("brand")}><Store/>{tx("品牌檔案", "Brand profile")}</button>
        <button type="button" aria-pressed={tab === "memory"} onClick={() => setTab("memory")}><Brain/>{tx("記憶", "Memory")}</button>
      </nav>
      <div className="cs-form-scroll" key={tab}><fieldset disabled={saving} className="cs-fields">
        {tab === "brand" ? <>
          <p>{tx("這個品牌的對話會使用以下資料，留空即可略過。", "These details guide replies in this brand’s chats. Leave any field blank to skip it.")}</p>
          {(Object.keys(brandFields) as (keyof typeof brandFields)[]).map(key =>
            <label key={key}>{names[key][0]}<input value={draft[key]} maxLength={brandFields[key]}
              placeholder={names[key][1]} required={key === "name" && !!brand.id}
              onChange={event => change({ [key]: event.target.value })}/></label>)}
        </> : memoryHub ? <div className="cs-memory-hub-entry">
          <Brain aria-hidden="true"/>
          <h3>{tx("品牌記憶", "Brand memory")}</h3>
          <p>{memoryHub.enabled
            ? tx(`${memoryHub.activeCount} 則使用中的記憶。你可以在對話中查看、編輯、暫停或移除。`, `${memoryHub.activeCount} active memories. Review, edit, pause or remove them from the conversation.`)
            : tx("記憶現已暫停。你仍然可以查看或編輯已儲存的項目。", "Memory is paused. You can still review or edit saved items.")}</p>
          <button type="button" className="s-btn s-primary"
            onClick={() => {
              if (dirty && !window.confirm(tx("放棄未儲存的品牌修改，開啟品牌記憶？", "Discard unsaved brand edits and open brand memory?"))) return;
              memoryHub.onOpen();
            }}>
            <Brain size={16} aria-hidden="true"/>{tx("開啟品牌記憶", "Open brand memory")}
          </button>
        </div> : <>
          <label className="cs-switch"><input type="checkbox" checked={draft.memoryEnabled}
            onChange={event => change({ memoryEnabled: event.target.checked })}/>{tx("在對話中使用已確認的偏好", "Use approved preferences in chats")}</label>
          <p>{tx("只會記住你確認的內容。暫停或移除記憶不會刪除原有對話。", "Only preferences you approve are saved. Pausing or removing them keeps the original chats.")}</p>
          {draft.memories.map((value, index) => <div className="cs-memory" key={index}>
            <textarea rows={2} aria-label={tx(`偏好 ${index+1}`, `Preference ${index+1}`)}
              value={value} maxLength={MEMORY_LENGTH}
              onChange={event => change({ memories: draft.memories.map((m,i) => i === index ? event.target.value : m) })}/>
            <button type="button" className="cs-icon" aria-label={tx(`移除偏好 ${index+1}`, `Remove preference ${index+1}`)}
              onClick={() => change({ memories: draft.memories.filter((_,i) => i !== index) })}><Trash2/></button>
          </div>)}
          <button className="cs-action" type="button" disabled={draft.memories.length >= MAX_MEMORIES}
            onClick={() => change({ memories: [...draft.memories, ""] })}><Plus/>{tx("新增偏好", "Add preference")}</button>
        </>}
      </fieldset></div>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="cs-action" onClick={close}>{tx("取消", "Cancel")}</button>
        <button className="cs-action cs-primary" disabled={saving || !dirty || (!!brand.id && !draft.name.trim())}>
          <Check/>{saving ? tx("儲存中…", "Saving…") : tx("儲存", "Save")}</button></footer>
    </form>
  </StudioDialog>;
}
