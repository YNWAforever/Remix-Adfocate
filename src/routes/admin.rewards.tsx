// src/routes/admin.rewards.tsx
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AdminAuthError, AdminRequestError, addGiftCodes, adminKeys, createGift, fetchGifts, updateGift,
  type AdminGift, type AdminGiftInput, type AdminGiftType,
} from "@/lib/admin";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { useAdminWorkspace } from "@/components/admin/AdminWorkspaceContext";
import { useStaffAccess } from "@/components/admin/StaffAccessContext";

export const Route = createFileRoute("/admin/rewards")({ component: RewardsAdmin });

const TYPE_LABEL: Record<AdminGiftType, string> = { voucher: "現金券", physical: "實物", digital: "電子", experience: "體驗" };
const input = "h-9 w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white px-2 text-sm";
const button = "rounded-full border-2 border-[var(--color-ink)] px-3 py-1 font-heading font-bold disabled:opacity-50";

type Form = { name: string; description: string; category: string; points_cost: string; gift_type: AdminGiftType; image_url: string; valid_from: string; valid_to: string };

const formFrom = (gift?: AdminGift): Form => ({
  name: gift?.name ?? "", description: gift?.description ?? "", category: gift?.category ?? "",
  points_cost: gift ? String(gift.points_cost) : "", gift_type: gift?.gift_type ?? "voucher",
  image_url: gift?.image_url ?? "", valid_from: gift?.valid_from ?? "", valid_to: gift?.valid_to ?? "",
});

const bodyFrom = (form: Form): AdminGiftInput => ({
  name: form.name, description: form.description, category: form.category,
  points_cost: Number(form.points_cost), gift_type: form.gift_type, image_url: form.image_url,
  valid_from: form.valid_from || null, valid_to: form.valid_to || null,
});

function RewardsAdmin() {
  const { workspace } = useAdminWorkspace();
  // Keyed by workspace: switching brands drops open drafts, so nothing saves into the wrong brand.
  return <RewardsForWorkspace key={workspace} workspace={workspace} />;
}

function RewardsForWorkspace({ workspace }: { workspace: string }) {
  const { authed, reportAuthError } = useAdminAuth();
  const access = useStaffAccess();
  // Without access context (previews) the API still enforces reward.settings.
  const canEdit = access ? access.can("reward.settings") : true;
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [addingCodes, setAddingCodes] = useState<string | null>(null);

  const list = useQuery({ queryKey: adminKeys.gifts(workspace), queryFn: () => fetchGifts(workspace), enabled: authed, retry: false });
  const visible = useCanShowPreviousData(list, adminKeys.gifts(workspace)) ? list.data : undefined;
  useEffect(() => {
    if (list.error instanceof AdminAuthError) reportAuthError(list.error);
  }, [list.error, reportAuthError]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-gifts"] });
  const toggle = useMutation({
    mutationFn: (gift: AdminGift) => updateGift(workspace, gift.id, { status: gift.status === "available" ? "closed" : "available" }),
    onSuccess: refresh,
    onError: (e) => {
      if (e instanceof AdminAuthError) reportAuthError(e);
      else window.alert(e instanceof AdminRequestError ? e.message : "操作失敗");
    },
  });

  return (
    <div className="space-y-4">
      {canEdit ? (
        <div className="flex justify-end">
          <button type="button" onClick={() => setEditing("new")} disabled={editing === "new"} className={`${button} bg-[var(--color-acid)]`}>+ 新獎賞</button>
        </div>
      ) : null}
      {editing === "new" ? (
        <GiftForm onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void refresh(); }} save={(body) => createGift(workspace, body)} />
      ) : null}

      <RequestFeedback error={list.error} stale={Boolean(visible)} retry={() => void list.refetch()} />
      {list.isLoading ? <p role="status" className="text-sm">載入中…</p> : null}
      {!list.isError && visible?.gifts.length === 0 ? <p className="text-sm text-[var(--color-soft-ink)]">此品牌尚未有獎賞。</p> : null}

      <ul className="space-y-3">
        {visible?.gifts.map((gift) => (
          <li key={gift.id} className="space-y-3 rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-heading font-bold">{gift.name}</p>
                  <span className="rounded-full border-2 border-[var(--color-ink)] px-2 py-0.5 text-xs font-bold">{gift.status === "available" ? "上架中" : "已下架"}</span>
                </div>
                <p className="text-xs text-[var(--color-soft-ink)]">
                  {gift.points_cost.toLocaleString("en-US")} 積分 · {TYPE_LABEL[gift.gift_type] ?? gift.gift_type} · 剩餘 {gift.codes_available} 個兌換碼
                  {gift.valid_from || gift.valid_to ? ` · ${gift.valid_from ?? "—"} 至 ${gift.valid_to ?? "—"}` : ""}
                </p>
              </div>
              {canEdit ? (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button type="button" onClick={() => setEditing(editing === gift.id ? null : gift.id)} className={`${button} bg-white`}>編輯</button>
                  <button type="button" onClick={() => setAddingCodes(addingCodes === gift.id ? null : gift.id)} className={`${button} bg-white`}>加入兌換碼</button>
                  <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(gift)} className={`${button} ${gift.status === "available" ? "bg-white" : "bg-[var(--color-acid)]"}`}>
                    {gift.status === "available" ? "下架" : "上架"}
                  </button>
                </div>
              ) : null}
            </div>
            {editing === gift.id ? (
              <GiftForm gift={gift} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void refresh(); }} save={(body) => updateGift(workspace, gift.id, body)} />
            ) : null}
            {addingCodes === gift.id ? (
              <CodesForm onCancel={() => setAddingCodes(null)} onSaved={() => { setAddingCodes(null); void refresh(); }} save={(codes) => addGiftCodes(workspace, gift.id, codes)} />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function GiftForm({ gift, save, onSaved, onCancel }: { gift?: AdminGift; save: (body: AdminGiftInput) => Promise<unknown>; onSaved: () => void; onCancel: () => void }) {
  const { reportAuthError } = useAdminAuth();
  const [form, setForm] = useState<Form>(() => formFrom(gift));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => save(bodyFrom(form)),
    onSuccess: onSaved,
    onError: (e) => {
      if (e instanceof AdminAuthError) { reportAuthError(e); return; }
      if (e instanceof AdminRequestError && e.fields) { setErrors(e.fields); return; }
      setFailure(e instanceof Error ? e.message : "儲存失敗");
    },
  });
  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const Err = ({ k }: { k: string }) => (errors[k] ? <span role="alert" className="block text-xs text-[var(--color-danger,#b00020)]">{errors[k]}</span> : null);

  return (
    <form
      aria-label={gift ? `編輯 ${gift.name}` : "新獎賞"}
      className="grid gap-3 rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] bg-[var(--color-paper)] p-3 sm:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); setErrors({}); setFailure(null); mutation.mutate(); }}
    >
      <label className="block text-sm sm:col-span-2">名稱<input aria-label="名稱" className={input} value={form.name} onChange={set("name")} /><Err k="name" /></label>
      <label className="block text-sm sm:col-span-2">簡介<textarea aria-label="簡介" rows={2} className={`${input} h-auto py-1`} value={form.description} onChange={set("description")} /><Err k="description" /></label>
      <label className="block text-sm">所需積分<input aria-label="所需積分" type="number" min={1} step={1} className={input} value={form.points_cost} onChange={set("points_cost")} /><Err k="points_cost" /></label>
      <label className="block text-sm">類型
        <select aria-label="類型" className={input} value={form.gift_type} onChange={set("gift_type")}>
          {(Object.keys(TYPE_LABEL) as AdminGiftType[]).map((type) => <option key={type} value={type}>{TYPE_LABEL[type]}</option>)}
        </select><Err k="gift_type" />
      </label>
      <label className="block text-sm">分類<input aria-label="分類" className={input} value={form.category} onChange={set("category")} /><Err k="category" /></label>
      <label className="block text-sm">圖片網址<input aria-label="圖片網址" type="url" className={input} value={form.image_url} onChange={set("image_url")} /><Err k="image_url" /></label>
      <label className="block text-sm">開始日期<input aria-label="開始日期" type="date" className={input} value={form.valid_from} onChange={set("valid_from")} /><Err k="valid_from" /></label>
      <label className="block text-sm">結束日期<input aria-label="結束日期" type="date" className={input} value={form.valid_to} onChange={set("valid_to")} /><Err k="valid_to" /></label>
      {failure ? <p role="alert" className="text-sm sm:col-span-2">{failure}</p> : null}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={mutation.isPending} className={`${button} bg-[var(--color-acid)]`}>{mutation.isPending ? "儲存中…" : "儲存"}</button>
        <button type="button" onClick={onCancel} className={`${button} bg-white`}>取消</button>
      </div>
    </form>
  );
}

function CodesForm({ save, onSaved, onCancel }: { save: (codes: string[]) => Promise<{ added: number }>; onSaved: () => void; onCancel: () => void }) {
  const { reportAuthError } = useAdminAuth();
  const [text, setText] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const codes = [...new Set(text.split(/[\s,]+/).map((code) => code.trim()).filter(Boolean))];
  const mutation = useMutation({
    mutationFn: () => save(codes),
    onSuccess: onSaved,
    onError: (e) => {
      if (e instanceof AdminAuthError) { reportAuthError(e); return; }
      setFailure(e instanceof AdminRequestError && e.code === "duplicate_codes" ? "部分兌換碼已存在，請移除重複的碼後再試。" : e instanceof Error ? e.message : "加入失敗");
    },
  });
  return (
    <form aria-label="加入兌換碼" className="space-y-2 rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] bg-[var(--color-paper)] p-3"
      onSubmit={(e) => { e.preventDefault(); setFailure(null); if (codes.length) mutation.mutate(); }}>
      <label className="block text-sm">兌換碼（每行一個）
        <textarea aria-label="兌換碼" rows={4} className={`${input} h-auto py-1 font-mono`} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {failure ? <p role="alert" className="text-sm">{failure}</p> : null}
      <div className="flex gap-2">
        <button type="submit" disabled={mutation.isPending || codes.length === 0} className={`${button} bg-[var(--color-acid)]`}>加入 {codes.length} 個</button>
        <button type="button" onClick={onCancel} className={`${button} bg-white`}>取消</button>
      </div>
    </form>
  );
}
