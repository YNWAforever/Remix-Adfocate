import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Markdown } from "@/components/Markdown";
import { RequestFeedback, canShowPreviousData, useCanShowPreviousData } from "@/components/RequestFeedback";
import {
  getAdminContent, createContent, updateContent, contentAction,
  listCategories, uploadContentImage, contentKeys, type AdminContentRow,
} from "@/lib/content";
import { AdminAuthError } from "@/lib/admin";
import { useAdminAuth } from "./AdminAuthContext";
import { CONTENT_KIND_LABELS, CONTENT_STATUS_LABELS, useAdminText } from "@/lib/adminLabels";

const EMPTY: Partial<AdminContentRow> = { kind: "article", audience: "creator", title_zh: "", body_zh: "", title_en: "", body_en: "" };

export function ContentEditor({ id }: { id: string }) {
  const isNew = id === "new";
  const { tx, label } = useAdminText();
  const { reportAuthError } = useAdminAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [lang, setLang] = useState<"zh" | "en">("zh");
  const [form, setForm] = useState<Partial<AdminContentRow>>(EMPTY);

  const existing = useQuery({
    queryKey: contentKeys.adminItem(id), enabled: !isNew,
    queryFn: async () => (await getAdminContent(id)).item,
  });
  const cats = useQuery({ queryKey: contentKeys.categories(), queryFn: listCategories });
  useEffect(() => {
    if (existing.error instanceof AdminAuthError) reportAuthError(existing.error);
    if (cats.error instanceof AdminAuthError) reportAuthError(cats.error);
  }, [existing.error, cats.error, reportAuthError]);

  // Seed only when the record identity changes: a background refetch (window focus) must never
  // overwrite the draft the operator is typing into.
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    const row = existing.data;
    if (!row || seeded.current === row.id) return;
    seeded.current = row.id;
    setForm(row);
  }, [existing.data]);

  const set = (patch: Partial<AdminContentRow>) => setForm((f) => ({ ...f, ...patch }));
  const titleField = lang === "zh" ? "title_zh" : "title_en";
  const bodyField = lang === "zh" ? "body_zh" : "body_en";

  const save = useMutation({
    mutationFn: async () => {
      if (isNew) return (await createContent(form)).item;
      return (await updateContent(id, { ...form, updated_at: form.updated_at })).item;
    },
    onSuccess: (item) => { qc.invalidateQueries({ queryKey: ["admin", "content"] }); if (isNew) navigate({ to: "/admin/content/$id", params: { id: item.id } }); else setForm(item); },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const act = useMutation({
    mutationFn: (a: "publish" | "unpublish" | "archive") => contentAction(id, a),
    onSuccess: ({ item }) => { setForm(item); qc.invalidateQueries({ queryKey: ["admin", "content"] }); },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const accessDenial = [save.error, act.error].find(error => !canShowPreviousData(error));
  const mutationError = accessDenial ?? (act.submittedAt > save.submittedAt ? act.error : save.error);
  const canShow = useCanShowPreviousData(existing, contentKeys.adminItem(id), mutationError);
  const busy = save.isPending || act.isPending;

  async function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const url = await uploadContentImage(file);
    set({ body_zh: `${form.body_zh ?? ""}\n\n![](${url})` });
  }

  if (!isNew && (!existing.data || !canShow)) return <div>
    {existing.isLoading && <p role="status">{tx("載入中…", "Loading…")}</p>}
    <RequestFeedback error={accessDenial ?? existing.error ?? mutationError} retry={() => void existing.refetch()} />
  </div>;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_240px]">
      <div className="space-y-3">
        <RequestFeedback error={existing.error} stale={Boolean(existing.data)} retry={() => void existing.refetch()} />
        <RequestFeedback error={mutationError} />
        <div className="flex items-center gap-2">
          <button onClick={() => setLang("zh")} className={`rounded-full border-2 border-[var(--color-ink)] px-3 text-sm ${lang === "zh" ? "bg-[var(--color-ink)] text-white" : ""}`}>中文</button>
          <button onClick={() => setLang("en")} className={`rounded-full border-2 border-[var(--color-ink)] px-3 text-sm ${lang === "en" ? "bg-[var(--color-ink)] text-white" : ""}`}>EN</button>
          {!isNew && <span className="ml-auto text-xs">{label(CONTENT_STATUS_LABELS, form.status ?? "")}</span>}
        </div>
        <input value={(form[titleField] as string) ?? ""} onChange={(e) => set({ [titleField]: e.target.value })}
          placeholder={tx("標題", "Title")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-lg font-bold" />
        <textarea value={(form[bodyField] as string) ?? ""} onChange={(e) => set({ [bodyField]: e.target.value })}
          placeholder={tx("以 Markdown 撰寫…", "Markdown…")} rows={14} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 font-mono text-sm" />
        <div className="rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] p-3">
          <p className="mb-1 text-xs uppercase">{tx("預覽", "Preview")}</p>
          <Markdown source={(form[bodyField] as string) ?? ""} />
        </div>
      </div>
      <aside className="space-y-3">
        <label className="block text-xs uppercase">{tx("類型", "Kind")}
          <select value={form.kind} onChange={(e) => set({ kind: e.target.value as AdminContentRow["kind"] })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
            <option value="article">{label(CONTENT_KIND_LABELS, "article")}</option><option value="announcement">{label(CONTENT_KIND_LABELS, "announcement")}</option>
          </select>
        </label>
        <label className="block text-xs uppercase">{tx("對象", "Audience")}
          <select value={form.audience ?? "creator"} onChange={(e) => set({ audience: e.target.value as AdminContentRow["audience"] })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
            <option value="creator">{tx("給創作者", "Creator-facing")}</option><option value="brand">{tx("給品牌", "Brand-facing")}</option>
          </select>
        </label>
        <label className="block text-xs uppercase">{tx("分類", "Category")}
          <select value={form.category_id ?? ""} onChange={(e) => set({ category_id: e.target.value || null })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
            <option value="">—</option>{cats.data?.categories.map((cat) => <option key={cat.id} value={cat.id}>{cat.label_zh}</option>)}
          </select>
        </label>
        <label className="block text-xs uppercase">{tx("封面圖片", "Cover image")}<input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) set({ cover_image_url: await uploadContentImage(f) }); }} className="mt-1 block w-full text-xs" /></label>
        {form.cover_image_url && <img src={form.cover_image_url} alt="" className="rounded border-2 border-[var(--color-ink)]" />}
        <label className="block text-xs uppercase">{tx("插入正文圖片", "Insert body image")}<input type="file" accept="image/*" onChange={onImage} className="mt-1 block w-full text-xs" /></label>
        <label className="flex items-center gap-2 text-xs uppercase"><input type="checkbox" checked={!!form.pinned} onChange={(e) => set({ pinned: e.target.checked, pinned_rank: e.target.checked ? 0 : null })} /> {tx("置頂於動態", "Pin to feed")}</label>
        <button disabled={busy} onClick={() => save.mutate()} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-acid)] p-2 font-bold">{tx("儲存", "Save")}</button>
        {!isNew && form.status !== "published" && <button disabled={busy} onClick={() => act.mutate("publish")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 font-bold">{tx("發佈", "Publish")}</button>}
        {!isNew && form.status === "published" && <button disabled={busy} onClick={() => act.mutate("archive")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-sm">{tx("封存", "Archive")}</button>}
      </aside>
    </div>
  );
}
