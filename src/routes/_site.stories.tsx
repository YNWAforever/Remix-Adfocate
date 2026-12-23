import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { CaseList } from "@/components/studio/AdfocateHome";
import { EndBand, Phrases } from "@/components/studio/SitePieces";
import { useStudioText } from "@/components/studio/StudioPrimitives";

export const Route = createFileRoute("/_site/stories")({
  component: StoriesPage,
});

/** Past work from the credential deck. Clients and creators stay unnamed until they clear public use. */
function StoriesPage() {
  const tx = useStudioText();
  return (
    <div className="a-home">
      <section className="ac-page-head end">
        <div className="a-wrap">
          <h1><Phrases>{tx("過往合作，我們做了甚麼。", "Past work, and what we did on it.")}</Phrases></h1>
          <p className="a-lede">{tx("未經授權，我們不會公開客戶或創作者的名稱，亦不會在此列出成效數字。", "We don’t name clients or creators without their permission, and we don’t quote results here.")}</p>
          <CaseList/>
        </div>
      </section>
      <EndBand id="stories-talk" title={tx("告訴我們你的行業", "Tell us your sector")}>
        <Link to="/contact" className="s-btn s-primary">{tx("與我們商討合作", "Talk to our team")}<ArrowRight size={17} aria-hidden/></Link>
        <Link to="/packages" className="s-btn">{tx("查看活動套餐", "See packages")}</Link>
      </EndBand>
    </div>
  );
}
