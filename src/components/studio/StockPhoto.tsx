import { STOCK_PHOTOS, type StockPhotoId } from "@/data/stockPhotos";
import { useStudioText } from "./StudioPrimitives";

/** Decorative by design: the text beside it carries the meaning, so the alt stays empty. */
export function StockPhoto({ id, focus = STOCK_PHOTOS[id], sizes = "(max-width: 767px) 100vw, 420px", eager = false, className }: { id: StockPhotoId; focus?: string; sizes?: string; eager?: boolean; className?: string }) {
  return <img className={className} src={`/stock/${id}.webp`} srcSet={`/stock/${id}-432.webp 432w, /stock/${id}.webp 864w`} sizes={sizes}
    width={864} height={1152} alt="" loading={eager ? "eager" : "lazy"} decoding="async" style={{ objectPosition: focus }}/>;
}

export function StockNote() {
  const tx = useStudioText();
  return <small className="ac-note">{tx("示意圖片，並非 Adfocate 創作者。", "Illustrative images. Not Adfocate creators.")}</small>;
}
