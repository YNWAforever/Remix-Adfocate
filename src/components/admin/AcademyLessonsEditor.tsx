import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminLessonKey, getAdminLessons, saveLesson, lessonAction, type AdminLesson, type LessonDraft } from "@/lib/academyProgress";
import { AdminAuthError, AdminRequestError } from "@/lib/admin";
import { useAdminAuth } from "./AdminAuthContext";
import { Markdown } from "../Markdown";
import { CONTENT_STATUS_LABELS, useAdminText } from "@/lib/adminLabels";
const empty: LessonDraft = { title_zh: "", title_en: "", body_zh: "", body_en: "", position: 0 };
const values = (row: LessonDraft): LessonDraft => ({ title_zh: row.title_zh, title_en: row.title_en, body_zh: row.body_zh, body_en: row.body_en, position: row.position });

export function AcademyLessonsEditor({ trackId, lang }: { trackId: string; lang: "zh" | "en" }) {
  const qc = useQueryClient(), key = adminLessonKey(trackId);
  const { tx, label } = useAdminText();
  const { reportAuthError } = useAdminAuth();
  const query = useQuery({ queryKey: key, queryFn: () => getAdminLessons(trackId), retry: false });
  useEffect(() => {
    if (query.error instanceof AdminAuthError) reportAuthError(query.error);
  }, [query.error, reportAuthError]);
  const [editing, setEditing] = useState(false), [selected, setSelected] = useState<AdminLesson | null>(null);
  const [form, setForm] = useState<LessonDraft>(empty), [approval, setApproval] = useState("");
  const dirty = JSON.stringify(form) !== JSON.stringify(selected ? values(selected) : empty);
  const update = (patch: Partial<LessonDraft>) => setForm(old => ({ ...old, ...patch }));
  const saved = (row: AdminLesson) => { setSelected(row); setForm(values(row)); setApproval(""); qc.invalidateQueries({ queryKey: key }); };
  const save = useMutation({
    mutationFn: () => saveLesson(trackId, form, selected),
    onSuccess: ({ item }) => saved(item),
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const action = useMutation({
    mutationFn: (type: "publish" | "archive") => lessonAction(trackId, selected!, type, approval),
    onSuccess: ({ item }) => saved(item),
    onError: (error) => { if (error instanceof AdminAuthError) reportAuthError(error); },
  });
  const busy = save.isPending || action.isPending;
  const error = save.error ?? action.error;
  const conflict = error instanceof AdminRequestError && error.status === 409;
  const latest = query.data?.items.find(row => row.id === selected?.id && row.content_version === selected.content_version);
  function choose(row: AdminLesson | null) {
    if (dirty && !window.confirm(tx("放棄未儲存的單元修改？", "Discard unsaved lesson edits?"))) return;
    setEditing(true); setSelected(row); setForm(row ? values(row) : empty); setApproval(""); save.reset(); action.reset();
  }
  function rebase() {
    if (!latest || !selected || latest.status === "archived") return;
    const next = values(latest);
    for (const k of Object.keys(empty) as (keyof LessonDraft)[]) if (form[k] !== selected[k]) Object.assign(next, { [k]: form[k] });
    setSelected(latest); setForm(next); save.reset(); action.reset();
  }
  const titleKey = lang === "zh" ? "title_zh" : "title_en", bodyKey = lang === "zh" ? "body_zh" : "body_en";
  return <section className="space-y-3 rounded border-2 border-[var(--color-ink)] p-3" aria-label={tx("編寫課程單元", "Lesson authoring")}>
    <h3 className="font-heading font-bold">{tx("課程單元", "Lessons")}</h3>
    <p className="text-sm">{tx("只發佈已核准的教材，並提供核准參考編號。未有教材請維持草稿。", "Published lessons require approved material and its reference.")}</p>
    {query.isPending && <p role="status">{tx("載入單元中…", "Loading lessons…")}</p>}
    {query.isError && <div role="alert"><p>{tx("單元列表載入失敗，原有輸入仍保留。", "Lesson list unavailable; draft preserved.")}</p><button onClick={() => query.refetch()}>{tx("重新載入單元列表", "Retry lesson list")}</button></div>}
    <ul className="space-y-2">{query.data?.items.map(row => <li key={`${row.id}:${row.content_version}`}>
      <button type="button" disabled={busy} onClick={() => choose(row)} className="underline">
        {row.title_zh || tx("未命名單元", "Untitled lesson")} · v{row.content_version} · {label(CONTENT_STATUS_LABELS, row.status)} · {row.position}
      </button>
    </li>)}</ul>
    <button type="button" disabled={busy || query.isError} onClick={() => choose(null)} className="btn-ink">{tx("新增單元", "New lesson")}</button>
    {editing && <fieldset disabled={busy} className="space-y-3 border-t-2 border-dashed pt-3">
      {selected && <p>v{selected.content_version} · {label(CONTENT_STATUS_LABELS, selected.status)} · {tx("修訂", "revision")} {selected.revision}</p>}
      {error && <div role="alert"><p>{conflict ? tx("版本有更新，請重新載入列表比較；草稿仍保留。", "Another revision exists; reload to compare.") : tx("單元未能儲存或發佈，輸入仍保留，可重試。", "Lesson save/publish failed; draft preserved.")} {error.message}</p></div>}
      {conflict && <div className="space-y-2">
        <button onClick={() => query.refetch()}>{tx("比較最新單元", "Compare latest lesson")}</button>
        {latest && <details><summary>{tx("最新單元修訂", "Latest lesson revision")} {latest.revision}</summary><Markdown source={latest[bodyKey]} /></details>}
        {latest && latest.status !== "archived" && <button onClick={rebase}>{tx("以最新版本為基礎保留草稿", "Keep draft on latest revision")}</button>}
      </div>}
      <label className="block text-sm">{tx("單元標題", "Lesson title")} ({lang === "zh" ? "中文" : "EN"})
        <input className="block w-full rounded border-2 p-2" value={form[titleKey]} onChange={e => update({ [titleKey]: e.target.value })} disabled={selected?.status === "archived"} />
      </label>
      <label className="block text-sm">{tx("單元正文", "Lesson body")} ({lang === "zh" ? "中文" : "EN"})
        <textarea className="block w-full rounded border-2 p-2 font-mono" rows={10} value={form[bodyKey]} onChange={e => update({ [bodyKey]: e.target.value })} disabled={selected?.status === "archived"} />
      </label>
      <label className="block text-sm">{tx("單元次序", "Lesson position")}
        <input type="number" min={0} max={10000} className="ml-2 rounded border-2 p-1" value={form.position} onChange={e => update({ position: Number(e.target.value) })} disabled={selected?.status === "archived"} />
      </label>
      <div className="rounded border-2 border-dashed p-3"><p className="text-xs">{tx("單元預覽", "Lesson preview")}</p><Markdown source={form[bodyKey]} /></div>
      {selected?.status !== "archived" && <button type="button" onClick={() => save.mutate()} className="btn-primary">{selected?.status === "published" ? tx("另存為新版本", "Save as new version") : tx("儲存單元", "Save lesson")}</button>}
      {selected?.status === "draft" && <>
        <label className="block text-sm">{tx("核准參考編號", "Approval reference")}
          <input className="block w-full rounded border-2 p-2" value={approval} maxLength={500} onChange={e => setApproval(e.target.value)} />
        </label>
        <button type="button" disabled={dirty || !approval.trim()} onClick={() => action.mutate("publish")} className="btn-primary disabled:opacity-50">{tx("發佈單元", "Publish lesson")}</button>
        {dirty && <p className="text-sm">{tx("先儲存單元修改，再發佈。", "Save lesson changes before publishing.")}</p>}
      </>}
      {selected && selected.status !== "archived" && <button type="button" disabled={dirty} onClick={() => action.mutate("archive")} className="ml-2 underline">{tx("封存單元", "Archive lesson")}</button>}
    </fieldset>}
  </section>;
}
