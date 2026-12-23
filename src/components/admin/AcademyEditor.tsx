import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Markdown } from "@/components/Markdown";
import { AcademyLessonsEditor } from "./AcademyLessonsEditor";
import { AcademyMetadataFields, rebaseAcademyMetadata, AcademyIdeaRebaseError } from "./AcademyMetadataFields";
import {
  getAdminAcademy, createAcademy, updateAcademy, academyAction, academyKeys,
  type AdminAcademyRow, type AcademyKind,
} from "@/lib/academy";
import { AdminAuthError } from "@/lib/admin";
import { useAdminAuth } from "./AdminAuthContext";
import { CONTENT_KIND_LABELS, CONTENT_STATUS_LABELS, useAdminText } from "@/lib/adminLabels";
import { AcademyIcon } from "@/components/AcademyIcon";

const EMPTY: Partial<AdminAcademyRow> = {
  kind: "guide_doc", slug: "", title_zh: "", title_en: "", body_zh: "", body_en: "",
  excerpt_zh: "", excerpt_en: "", category: null, required_level: null, emoji: "", color: "", sort: 0, metadata: {},
};
const KINDS: AcademyKind[] = ["guide_doc", "track", "playbook", "resource"];
const EDIT_FIELDS: (keyof AdminAcademyRow)[] = ["kind", "slug", "title_zh", "title_en", "excerpt_zh", "excerpt_en", "body_zh", "body_en", "category", "required_level", "emoji", "color", "sort", "metadata"];
function editedFields(form: Partial<AdminAcademyRow>, baseline: Partial<AdminAcademyRow>) {
  const patch: Partial<AdminAcademyRow> = {};
  for (const key of EDIT_FIELDS) {
    if (JSON.stringify(form[key]) !== JSON.stringify(baseline[key])) Object.assign(patch, { [key]: form[key] });
  }
  return patch;
}

export function AcademyEditor({ id }: { id: string }) {
  const isNew = id === "new";
  const { tx, label } = useAdminText();
  const { reportAuthError } = useAdminAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [lang, setLang] = useState<"zh" | "en">("zh");
  const [form, setForm] = useState<Partial<AdminAcademyRow>>(EMPTY);
  const baseline = useRef<Partial<AdminAcademyRow>>(EMPTY);
  const [rebaseError, setRebaseError] = useState<string | null>(null);

  const existing = useQuery({
    queryKey: academyKeys.adminItem(id), enabled: !isNew,
    queryFn: async () => (await getAdminAcademy(id)).item,
  });
  useEffect(() => {
    if (existing.error instanceof AdminAuthError) reportAuthError(existing.error);
  }, [existing.error, reportAuthError]);

  // Seed only when the record identity changes: a background refetch (window focus) must never
  // overwrite the draft the operator is typing into.
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    const row = existing.data;
    if (!row || seeded.current === row.id) return;
    seeded.current = row.id;
    baseline.current = row;
    setForm(row);
  }, [existing.data]);

  const set = (patch: Partial<AdminAcademyRow>) => setForm((f) => ({ ...f, ...patch }));
  const titleField = lang === "zh" ? "title_zh" : "title_en";
  const bodyField = lang === "zh" ? "body_zh" : "body_en";
  const showBody = KINDS.includes(form.kind as AcademyKind);

  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, metadata: form.metadata ?? {} };
      if (isNew) return (await createAcademy(payload)).item;
      return (await updateAcademy(id, { ...editedFields(payload, baseline.current), updated_at: baseline.current.updated_at })).item;
    },
    onSuccess: (item) => {
      baseline.current = item;
      qc.invalidateQueries({ queryKey: ["admin", "academy"] });
      if (isNew) navigate({ to: "/admin/academy/$id", params: { id: item.id } });
      else setForm(item);
    },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const act = useMutation({
    mutationFn: (a: "publish" | "unpublish" | "archive") => academyAction(id, a),
    onSuccess: ({ item }) => { baseline.current = item; setForm(item); qc.invalidateQueries({ queryKey: ["admin", "academy"] }); },
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const comparison = useMutation({
    mutationFn: () => getAdminAcademy(id),
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const busy = save.isPending || act.isPending || comparison.isPending;
  const mutationError = save.error ?? act.error;
  const conflict = save.error && "status" in save.error && save.error.status === 409;
  const unsaved = JSON.stringify(form) !== JSON.stringify(baseline.current);

  function keepDraftOnLatest() {
    const latest = comparison.data?.item;
    if (!latest) return;
    try {
      const rebased = { ...latest, ...editedFields(form, baseline.current),
        metadata: rebaseAcademyMetadata(form.metadata ?? {}, baseline.current.metadata ?? {}, latest.metadata ?? {}) };
      baseline.current = latest;
      setForm(rebased);
      setRebaseError(null); save.reset(); comparison.reset();
    } catch (error) {
      if (!(error instanceof AcademyIdeaRebaseError)) throw error;
      setRebaseError(error.message);
    }
  }

  if (!isNew && !existing.data) return (
    <div role={existing.isError ? "alert" : "status"}>
      {existing.isError ? <><p>{tx("內容載入失敗，請重試。", "Failed to load content.")}</p><button onClick={() => existing.refetch()}>{tx("重試", "Retry")}</button></> : tx("載入中…", "Loading…")}
    </div>
  );

  return (
    <fieldset disabled={busy} className="grid gap-4 lg:grid-cols-[1fr_240px]">
      <div className="space-y-3">
        {mutationError && <p role="alert" className="text-sm text-[var(--color-magenta)]">{tx("儲存或發佈失敗，輸入仍保留，可重試。", "Save or publish failed; your draft is preserved.")} {mutationError.message}</p>}
        {conflict && <div className="space-y-2 border-2 border-[var(--color-ink)] p-3">
          <p>{tx("版本有更新。請比較最新內容，確認後再儲存你的改動。", "Another version exists; compare it before retrying.")}</p>
          <button type="button" onClick={() => comparison.mutate()}>{tx("比較最新版本", "Compare latest")}</button>
          {comparison.error && <p role="alert">{tx("載入失敗，可重試。", "Loading failed; retry.")} {comparison.error.message}</p>}
          {rebaseError && <>
            <p role="alert">{rebaseError}</p>
            {comparison.data && <button type="button" onClick={() => {
              const latest = comparison.data?.item;
              if (!latest) return;
              const ideas = latest.metadata.ideas;
              setForm(current => ({ ...current, metadata: { ...current.metadata, ideas } }));
              setRebaseError(null);
            }}>{tx("採用最新內容點子，捨棄本機修改", "Use latest ideas and discard local idea edits")}</button>}
          </>}
          {comparison.data && <>
            <dl className="space-y-2 break-words text-sm">
              <dt>{tx("最新標題", "Latest title")}</dt><dd>{comparison.data.item[lang === "zh" ? "title_zh" : "title_en"]}</dd>
              <dt>{tx("最新正文", "Latest body")}</dt><dd className="whitespace-pre-wrap">{comparison.data.item[lang === "zh" ? "body_zh" : "body_en"]}</dd>
              {Array.isArray(comparison.data.item.metadata.ideas) && <>
                <dt>{tx("最新內容點子", "Latest content ideas")}</dt><dd><ul>{comparison.data.item.metadata.ideas.map((idea, index) => <li key={index} className="whitespace-pre-wrap">
                  {typeof idea === "string" ? idea : <>{typeof idea?.zh === "string" ? idea.zh : ""}<br />{typeof idea?.en === "string" ? idea.en : ""}</>}
                </li>)}</ul></dd>
              </>}
              <dt>{tx("最新學習時間", "Latest learning time")}</dt><dd>{typeof comparison.data.item.metadata.duration === "string" ? comparison.data.item.metadata.duration : String((comparison.data.item.metadata.duration as Record<string, unknown> | undefined)?.[lang] ?? "")}</dd>
            </dl>
            <p>{tx("確認後會保留你修改的欄位；未修改欄位沿用最新版本。", "Only your edited fields will be carried forward.")}</p>
            <button type="button" onClick={keepDraftOnLatest}>{tx("在此版本上保留我的修改", "Keep my edits on this revision")}</button>
          </>}
        </div>}
        <div className="flex items-center gap-2">
          <button onClick={() => setLang("zh")} className={`rounded-full border-2 border-[var(--color-ink)] px-3 text-sm ${lang === "zh" ? "bg-[var(--color-ink)] text-white" : ""}`}>中文</button>
          <button onClick={() => setLang("en")} className={`rounded-full border-2 border-[var(--color-ink)] px-3 text-sm ${lang === "en" ? "bg-[var(--color-ink)] text-white" : ""}`}>EN</button>
          {!isNew && <span className="ml-auto text-xs">{label(CONTENT_STATUS_LABELS, form.status ?? "")}</span>}
        </div>
        <label className="block text-sm">{tx("標題", "Title")} ({lang === "zh" ? "中文" : "EN"})
          <input value={(form[titleField] as string) ?? ""} onChange={(e) => set({ [titleField]: e.target.value })} disabled={busy}
            placeholder={tx("標題", "Title")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-lg font-bold" />
        </label>
        <label className="block text-sm">{tx("摘要", "Excerpt")} ({lang === "zh" ? "中文" : "EN"})
          <input value={(form[lang === "zh" ? "excerpt_zh" : "excerpt_en"] as string) ?? ""} onChange={(e) => set({ [lang === "zh" ? "excerpt_zh" : "excerpt_en"]: e.target.value })} disabled={busy}
            placeholder={tx("摘要／簡短描述", "Excerpt / short description")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-sm" />
        </label>
        {showBody && (
          <>
            <label className="block text-sm">{tx("正文", "Body")} ({lang === "zh" ? "中文" : "EN"})
              <textarea value={(form[bodyField] as string) ?? ""} onChange={(e) => set({ [bodyField]: e.target.value })} disabled={busy}
                placeholder={tx("以 Markdown 撰寫…", "Markdown…")} rows={12} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 font-mono text-sm" />
            </label>
            <div className="rounded-[var(--radius)] border-2 border-dashed border-[var(--color-ink)] p-3">
              <p className="mb-1 text-xs uppercase">{tx("預覽", "Preview")}</p>
              <Markdown source={(form[bodyField] as string) ?? ""} />
            </div>
          </>
        )}
        <AcademyMetadataFields kind={form.kind ?? "guide_doc"} lang={lang} metadata={form.metadata ?? {}} onChange={metadata => set({ metadata })} />
        {!isNew && form.kind === "track" && <AcademyLessonsEditor key={id} trackId={id} lang={lang} />}
      </div>
      <aside className="space-y-3">
        <label className="block text-xs uppercase">{tx("類型", "Kind")}
          <select value={form.kind} onChange={(e) => set({ kind: e.target.value as AcademyKind })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
            {KINDS.map((k) => <option key={k} value={k}>{label(CONTENT_KIND_LABELS, k)}</option>)}
          </select>
        </label>
        <label className="block text-xs uppercase">{tx("網址代號", "Slug")}
          <input value={form.slug ?? ""} onChange={(e) => set({ slug: e.target.value })} disabled={!isNew && form.status !== "draft"}
            className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm" />
        </label>
        {form.kind === "guide_doc" && (
          <label className="block text-xs uppercase">{tx("分類", "Category")}
            <select value={form.category ?? ""} onChange={(e) => set({ category: e.target.value || null })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
              <option value="">—</option><option value="start">{tx("入門", "start")}</option><option value="missions">{tx("任務", "missions")}</option><option value="rewards">{tx("獎賞", "rewards")}</option><option value="account">{tx("帳戶", "account")}</option>
            </select>
          </label>
        )}
        {form.kind === "track" && (
          <label className="block text-xs uppercase">{tx("所需等級", "Required level")}
            <select value={form.required_level ?? ""} onChange={(e) => set({ required_level: e.target.value || null })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm">
              <option value="">—</option>{["L0","L1","L2","L3","L4","L5","L6"].map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
        )}
        <label className="block text-xs uppercase">{tx("圖示（輸入表情符號）", "Icon (enter an emoji)")}<span className="mt-1 flex items-center gap-2"><input value={form.emoji ?? ""} onChange={(e) => set({ emoji: e.target.value })} className="w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm" /><AcademyIcon emoji={form.emoji} size={20} /></span><span className="mt-1 block text-[11px] normal-case text-[var(--color-soft-ink)]">{tx("前台會顯示右邊的圖示。", "The app shows the icon on the right.")}</span></label>
        <label className="block text-xs uppercase">{tx("顏色", "Color")}<input value={form.color ?? ""} onChange={(e) => set({ color: e.target.value })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm" /></label>
        <label className="block text-xs uppercase">{tx("排序", "Sort")}<input type="number" value={form.sort ?? 0} onChange={(e) => set({ sort: Number(e.target.value) })} className="mt-1 w-full rounded border-2 border-[var(--color-ink)] p-1 text-sm" /></label>
        <button disabled={busy} onClick={() => save.mutate()} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-acid)] p-2 font-bold">{tx("儲存", "Save")}</button>
        {!isNew && unsaved && <p className="text-sm">{tx("發佈或封存前，請先儲存改動。", "Save changes before publishing or archiving.")}</p>}
        {!isNew && form.status !== "published" && <button disabled={busy || unsaved} onClick={() => act.mutate("publish")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 font-bold">{tx("發佈", "Publish")}</button>}
        {!isNew && form.status === "published" && <button disabled={busy || unsaved} onClick={() => act.mutate("archive")} className="w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] p-2 text-sm">{tx("封存", "Archive")}</button>}
      </aside>
    </fieldset>
  );
}
