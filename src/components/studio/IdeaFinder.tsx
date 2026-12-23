import { Link } from "@tanstack/react-router";
import { ArrowRight, Shuffle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { communityIdeas, type CommunityIdea } from "@/data/communityIdeas";
import { localized } from "@/data/legacyAdfocateContent";
import type { StockPhotoId } from "@/data/stockPhotos";
import { useI18n } from "@/lib/i18n";
import { StockNote, StockPhoto } from "./StockPhoto";
import { useStudioText } from "./StudioPrimitives";

/** One idea per photo, so moving on always changes the picture. */
const seen = new Set<StockPhotoId>();
export const HERO_IDEAS = communityIdeas.filter((idea): idea is CommunityIdea & { photo: StockPhotoId } => {
  if (!idea.photo || seen.has(idea.photo)) return false;
  seen.add(idea.photo);
  return true;
});

/** Home hero: people first, at full height, with something to shoot in the corner. */
export function PeopleHero({ children }: { children: ReactNode }) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const [index, setIndex] = useState(0);
  const idea = HERO_IDEAS[index];
  const beside = HERO_IDEAS[(index + 1) % HERO_IDEAS.length];

  return <section className="ac-people" aria-labelledby="a-hero-title">
    <div className="ac-hero-copy">{children}</div>
    <div className="ac-people-side">
      <div className="ac-portraits">
        {[idea, beside].map(item => <div key={item.photo}><StockPhoto id={item.photo} sizes="(max-width: 1023px) 50vw, 420px" eager/></div>)}
      </div>
      <div className="ac-idea" role="group" aria-label={tx("拍攝點子", "Idea finder")}>
        <div aria-live="polite"><span>{idea.format}</span><strong>{localized(idea.title, lang)}</strong></div>
        <Link to="/community" hash={idea.id}>{tx("看分鏡", "See the shots")}<ArrowRight size={16} aria-hidden/></Link>
        <button type="button" className="s-btn" onClick={() => setIndex((index + 1) % HERO_IDEAS.length)}><Shuffle size={16} aria-hidden/>{tx("換一個", "Next idea")}</button>
        <StockNote/>
      </div>
    </div>
  </section>;
}
