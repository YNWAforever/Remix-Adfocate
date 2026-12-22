import { ArrowRight, Globe2 } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLockup } from "@/components/BrandLockup";
import { useI18n } from "@/lib/i18n";
import { Sprout, useStudioText } from "./StudioPrimitives";
import "./studio-access.css";

export function StudioAccess({ children }: { children: ReactNode }) {
  const { lang, setLang } = useI18n();
  const tx = useStudioText();
  return <div className="studio cs-access">
    <header>
      <BrandLockup product/>
      <button type="button" aria-label={tx("切換語言", "Switch language")}
        onClick={() => setLang(lang === "en" ? "zh" : "en")}>
        <Globe2 size={17}/>{tx("EN", "繁中")}
      </button>
    </header>
    <section className="cs-access-body">
      <Sprout/>
      {children}
    </section>
  </div>;
}

export function StudioSampleWelcome() {
  const tx = useStudioText();
  return <StudioAccess>
    <h1>{tx("創作工作室", "Creator Studio")}</h1>
    <p>{tx("免登入試用。對話和品牌設定只會保留到你重新整理頁面。", "Try a sample chat without signing in. Chats and brand settings reset on refresh.")}</p>
    <a href="/creator" className="cs-access-start">{tx("試用工作室", "Try the studio")}<ArrowRight size={19}/></a>
  </StudioAccess>;
}
