// src/components/admin/AdminTopBar.tsx
import { useLocation } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useAdminText } from "@/lib/adminLabels";
import { useAdminAuth } from "./AdminAuthContext";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { adminPageTitleKey } from "./adminNavItems";
import { useStaffAccess } from "./StaffAccessContext";

export function AdminTopBar({ onMenu, navOpen }: { onMenu: () => void; navOpen: boolean }) {
  const { t } = useI18n();
  const { tx } = useAdminText();
  const { staff, signOut } = useAdminAuth();
  const { pathname } = useLocation();
  const access=useStaffAccess();
  const roles={workspace_admin:tx("工作空間管理員","Workspace admin"),operator:tx("營運員","Operator"),reviewer:tx("審稿員","Reviewer"),finance_viewer:tx("財務檢視員","Finance viewer")};

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b-2 border-[var(--color-ink)] bg-[var(--color-paper)] px-4 py-3">
      <button
        type="button"
        onClick={onMenu}
        aria-label={navOpen ? t("app.admin.closeNav") : t("app.admin.openNav")}
        aria-expanded={navOpen}
        aria-controls="admin-mobile-nav"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white lg:hidden"
      >
        <Menu size={18} aria-hidden />
      </button>
      <h1 className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] font-display text-lg font-bold [overflow-wrap:anywhere] lg:basis-full">{t(adminPageTitleKey(pathname))}</h1>
      <div className="ml-auto flex w-full min-w-0 flex-wrap items-center gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto]">
        <div className="min-w-0 lg:flex lg:min-h-16 lg:items-center"><WorkspaceSwitcher /></div>
        <div className="min-w-0 lg:flex lg:min-h-16 lg:items-center">
        {access?.loading&&<span role="status" className="text-xs">{tx("核實職責中…", "Checking access…")}</span>}
        {access?.error?<div role="alert" className="max-w-sm text-sm"><p>{tx("暫時無法核實職責", "Access unavailable")}</p><button type="button" className="min-h-11 underline" onClick={()=>void access.refresh()}>{tx("重新核實", "Retry access")}</button></div>:access?.access&&<span aria-label={tx("職責","Staff role")} className="max-w-xs text-xs [overflow-wrap:anywhere]">{access.access.workspace?.role?roles[access.access.workspace.role]:tx("未獲派營運職責", "No assigned workspace role")}{access.can("content.manage")?` · ${tx("內容編輯","Content editor")}`:""}</span>}
        </div>
        {staff?.email ? (
          <span className="hidden max-w-xs truncate text-xs text-[var(--color-soft-ink)] lg:inline">{staff.email}</span>
        ) : null}
        <button
          type="button"
          onClick={() => void signOut()}
          className="min-h-11 shrink-0 rounded-full border-2 border-[var(--color-ink)] bg-white px-3 py-1 text-sm font-heading font-bold"
        >
          {t("app.admin.signOut")}
        </button>
      </div>
    </header>
  );
}
