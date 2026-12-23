import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/** Copies text and says whether it worked; browsers can refuse clipboard access. */
export function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const current = result?.text === text ? result : null;
  async function copy() {
    let ok = false;
    try {
      if (navigator.clipboard) { await navigator.clipboard.writeText(text); ok = true; }
    } catch { /* reported on the button */ }
    setResult({ text, ok });
  }
  return (
    <button type="button" className={className} onClick={() => void copy()}>
      <span aria-live="polite">{current ? t(current.ok ? "common.copied" : "common.copyFailed") : label}</span>
    </button>
  );
}
