import { STUDIO_SHELL } from "@/lib/features";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { acceptBrand, BrandAuthError } from "@/lib/brand";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/brand_/auth/callback")({ component: BrandCallback });

function BrandCallback() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const startedRef = useRef(false);
  const [failure, setFailure] = useState<"generic" | "unverified" | null>(null);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get("code");
        if (!code) throw new Error("no auth code in callback URL");
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        await acceptBrand();
        navigate({ to: "/brand" });
      } catch (error) {
        setFailure(error instanceof BrandAuthError && error.code === "email_unverified" ? "unverified" : "generic");
      }
    })();
  }, [navigate]);
  if (failure) {
    return (
      <div className="s-auth relative flex min-h-screen items-center justify-center px-6">
        <div className="dot-pattern absolute inset-0 opacity-30" aria-hidden="true" />
        <div className="pastel-card relative z-10 w-full max-w-sm space-y-5 p-8 text-center">
          <span className="sticker">{STUDIO_SHELL ? "KOCmax" : "Adfocate"}</span>
          <h1 role="alert" className="font-display text-lg font-bold text-[var(--color-ink)]">
            {t(failure === "unverified" ? "app.brand.emailUnverified" : "app.brand.callbackFailed")}
          </h1>
          <a href="/brand/login" className="btn-primary inline-flex">{t("app.brand.toLogin")}</a>
        </div>
      </div>
    );
  }
  return (
    <div className="s-auth relative flex min-h-screen items-center justify-center px-6">
      <div className="dot-pattern absolute inset-0 opacity-30" aria-hidden="true" />
      <div className="pastel-card relative z-10 w-full max-w-sm space-y-5 p-8 text-center">
        <span className="sticker">{STUDIO_SHELL ? "KOCmax" : "Adfocate"}</span>
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-[var(--color-ink)] border-t-transparent" aria-hidden="true" />
        <p className="font-display text-lg font-bold text-[var(--color-ink)]">{t("app.brand.callbackWorking")}</p>
      </div>
    </div>
  );
}
