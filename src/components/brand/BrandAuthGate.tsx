import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { brandKeys, fetchBrandMe, BrandAuthError, type BrandMe } from "@/lib/brand";
import { useI18n } from "@/lib/i18n";

export function BrandAuthGate({ children }: {
  children: (brand: BrandMe, reportAuthError: (error: unknown) => void, signOut: () => Promise<void>) => ReactNode;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const signingOut = useRef(false);
  const [failure, setFailure] = useState<401 | 403 | null>(null);
  const [leaving, setLeaving] = useState(false);
  const q = useQuery({ queryKey: brandKeys.me(), queryFn: fetchBrandMe, retry: false, enabled: !leaving });

  const clearBrandQueries = useCallback((includeMe = false) => {
    qc.removeQueries({
      predicate: (query) => {
        const scope = query.queryKey[0];
        return typeof scope === "string" && scope.startsWith("brand-") && (includeMe || scope !== "brand-me");
      },
    });
  }, [qc]);

  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    setLeaving(true);
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // The login route reselects the session after local cache invalidation.
    } finally {
      clearBrandQueries(true);
      signingOut.current = false;
      navigate({ to: "/brand/login" });
    }
  }, [clearBrandQueries, navigate]);

  const reportAuthError = useCallback((error: unknown) => {
    if (!(error instanceof BrandAuthError)) return;
    if (error.status === 401) {
      setFailure(401);
      clearBrandQueries();
      void Promise.resolve(supabase.auth.signOut({ scope: "local" })).catch(() => undefined);
      return;
    }
    clearBrandQueries(true);
    setFailure(403);
  }, [clearBrandQueries]);

  const { refetch } = q;
  useEffect(() => {
    const auth = supabase.auth;
    if (typeof auth.onAuthStateChange !== "function") return;
    const { data } = auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearBrandQueries(true);
        setFailure(401);
      } else if (event === "SIGNED_IN" && failure === 401) {
        setFailure(null);
        void refetch();
      }
    });
    return () => data?.subscription?.unsubscribe();
  }, [clearBrandQueries, failure, refetch]);

  if (failure || (q.error instanceof BrandAuthError && (q.error.status === 401 || q.error.status === 403))) {
    const denied = (failure ?? (q.error as BrandAuthError).status) === 403;
    return (
      <main className="mx-auto max-w-sm space-y-3 p-6 text-center">
        <h1 className="font-display text-xl font-bold">{t("app.brand.title")}</h1>
        <p role="alert" className="text-sm text-[var(--color-soft-ink)]">
          {t(denied ? "app.brand.noAccess" : "app.brand.signInRequired")}
        </p>
        <a href="/brand/login" className="block rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-acid)] py-2 font-heading font-bold">{t("app.brand.toLogin")}</a>
        <button type="button" onClick={() => void signOut()} className="text-xs underline">{t("app.brand.signOut")}</button>
      </main>
    );
  }
  if (q.error) {
    return (
      <main className="mx-auto max-w-sm space-y-3 p-6 text-center">
        <h1 className="font-display text-xl font-bold">{t("app.brand.title")}</h1>
        <p role="alert" className="text-sm text-[var(--color-soft-ink)]">{t("app.brand.loadError")}</p>
        <button type="button" onClick={() => void q.refetch()} className="rounded-full border-2 border-[var(--color-ink)] px-4 py-2 font-heading font-bold">{t("common.retry")}</button>
        <button type="button" onClick={() => void signOut()} className="text-xs underline">{t("app.brand.signOut")}</button>
      </main>
    );
  }
  if (q.isLoading || !q.data) {
    return <main className="p-8 text-sm text-[var(--color-soft-ink)]" role="status">{t("common.loading")}</main>;
  }
  return <>{children(q.data.brand, reportAuthError, signOut)}</>;
}
