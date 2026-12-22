import { StudioTable } from "@/components/studio/StudioTable";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listAdminAcademy, academyKeys } from "@/lib/academy";
import { useI18n } from "@/lib/i18n";
import { CONTENT_KIND_LABELS, CONTENT_STATUS_LABELS, useAdminText } from "@/lib/adminLabels";
import { RequestFeedback, useCanShowPreviousData } from "@/components/RequestFeedback";
import { AcademyIcon } from "@/components/AcademyIcon";

export const Route = createFileRoute("/admin/academy/")({ component: AcademyList });

function AcademyList() {
  const { t } = useI18n();
  const { tx, label } = useAdminText();
  const [kind, setKind] = useState("");
  const query = useQuery({ queryKey: academyKeys.adminList(kind || "all"), queryFn: () => listAdminAcademy(kind), retry: false });
  const data = useCanShowPreviousData(query, academyKeys.adminList(kind || "all")) ? query.data : undefined;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">{t("app.admin.academy.title")}</h2>
        <Link to="/admin/academy/$id" params={{ id: "new" }} className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-[var(--color-acid)] px-3 py-1.5 text-sm font-bold">
          {t("app.admin.academy.new")}
        </Link>
      </div>
      <select aria-label={tx("內容類型", "Content kind")} value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-[var(--radius)] border-2 border-[var(--color-ink)] px-2 py-1 text-sm">
        <option value="">{tx("全部", "All")}</option>{(["guide_doc", "track", "playbook", "resource"] as const).map((value) => <option key={value} value={value}>{label(CONTENT_KIND_LABELS, value)}</option>)}
      </select>
      <RequestFeedback error={query.error} stale={Boolean(data)} retry={() => void query.refetch()} />
      {query.isLoading ? <p role="status" className="text-sm text-[var(--color-soft-ink)]">{t("common.loading")}</p>
        : !query.isError && data?.items.length === 0 ? <p className="text-sm text-[var(--color-soft-ink)]">{t("app.admin.academy.empty")}</p>
        : data?.items.length ? (
          <StudioTable className="w-full border-collapse text-sm">
            <thead><tr className="border-b-2 border-[var(--color-ink)] text-left text-xs uppercase"><th className="p-2">{tx("標題", "Title")}</th><th className="p-2">{tx("類型", "Kind")}</th><th className="p-2">{tx("狀態", "Status")}</th><th /></tr></thead>
            <tbody>
              {data.items.map((it) => (
                <tr key={it.id} className="border-b border-gray-200">
                  <td className="p-2"><span className="inline-flex items-center gap-2"><AcademyIcon emoji={it.emoji} size={16} />{it.title_zh}</span></td>
                  <td className="p-2">{label(CONTENT_KIND_LABELS, it.kind)}</td>
                  <td className="p-2">{label(CONTENT_STATUS_LABELS, it.status)}</td>
                  <td className="p-2"><Link to="/admin/academy/$id" params={{ id: it.id }} className="underline">{tx("編輯", "Edit")}</Link></td>
                </tr>
              ))}
            </tbody>
          </StudioTable>
        ) : null}
    </div>
  );
}
