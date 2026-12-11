import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchWorkspaces, adminMissionKeys, AdminAuthError, AdminRequestError } from "@/lib/admin";
import { useAdminAuth } from "./AdminAuthContext";
import { useAdminWorkspace } from "./AdminWorkspaceContext";
import { useStaffAccess } from "./StaffAccessContext";
import { useAdminText } from "@/lib/adminLabels";

export function WorkspaceSwitcher() {
  const { authed, reportAuthError } = useAdminAuth();
  const { tx } = useAdminText();
  const { workspace, workspaceSlug, setWorkspace } = useAdminWorkspace();
  const [rejectedWorkspace, setRejectedWorkspace] = useState<string | null>(null);
  const access=useStaffAccess();
  const ws = useQuery({
    queryKey: adminMissionKeys.workspaces,
    queryFn: fetchWorkspaces,
    enabled: authed && (!access || Boolean(access.access?.workspace)),
    retry: false,
  });
  useEffect(() => {
    if (ws.error instanceof AdminAuthError) reportAuthError(ws.error);
  }, [ws.error, reportAuthError]);
  useEffect(() => {
    if (!ws.data) return;
    if (!workspace && !rejectedWorkspace && ws.data.workspaces.length === 1) {
      const only = ws.data.workspaces[0]; setWorkspace(only.id, only.slug); return;
    }
    if (!workspace) return;
    const selected = ws.data.workspaces.find((item) => item.id === workspace);
    if (!selected) {
      // An inaccessible proof deep link must not silently become a read in the
      // only remaining workspace. Require an explicit selection after rejection.
      setRejectedWorkspace(workspace);
      setWorkspace("", "");
      return;
    }
    setRejectedWorkspace(null);
    if (selected.slug !== workspaceSlug) setWorkspace(workspace, selected.slug);
  }, [setWorkspace, workspace, workspaceSlug, ws.data, rejectedWorkspace]);

  if(access?.access?.workspace===null)return <span className="text-sm">{access.can("content.manage")?tx("平台內容", "Platform content"):tx("未有工作空間成員資格，請聯絡工作空間負責人", "No workspace membership")}</span>;
  if(access&&!access.access)return workspace && access.error instanceof AdminRequestError && access.error.status === 404
    ? <button type="button" className="min-h-11 text-sm underline" onClick={() => setWorkspace("", "")}>{tx("重新核實目前工作空間", "Use current workspace")}</button>
    : null;
  if (ws.isError) return <div role="alert" className="space-y-2 text-sm">
    <p>{tx("無法載入工作空間。若已登入但未獲分配，請聯絡工作空間負責人。", "Workspace access could not be loaded. Ask the owner to check membership.")}</p>
    <button type="button" onClick={() => void ws.refetch()}>{tx("重試", "Retry")}</button>
  </div>;
  if (ws.isLoading) return <span role="status">{tx("載入工作空間…", "Loading workspaces…")}</span>;
  if (ws.data?.workspaces.length === 0) return <p role="alert">{tx("未有獲授權的工作空間，請聯絡工作空間負責人。", "No authorized workspace. Contact the workspace owner.")}</p>;

  return (
    <select
      aria-label={tx("工作空間", "workspace")}
      className="min-h-11 max-w-full rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white px-2 py-1 text-sm"
      value={workspace}
      onChange={(e) => {
        const id = e.target.value;
        const selected = ws.data?.workspaces.find((item) => item.id === id);
        setWorkspace(id, selected?.slug ?? "");
      }}
    >
      {(ws.data?.workspaces.length !== 1 || rejectedWorkspace) && <option value="">{rejectedWorkspace ? tx("選擇工作空間", "Select a workspace") : tx("全部已授權範圍", "All authorized workspaces")}</option>}
      {(ws.data?.workspaces ?? []).map((w) => (
        <option key={w.id} value={w.id}>{w.name}</option>
      ))}
    </select>
  );
}
