/**
 * Official adFocate artwork (Brand Guideline v1.5: never retype the logo; 120 px digital floor).
 * When `product` is set, KOCmax follows as a subordinate typographic lockup (p.22).
 */
export function BrandLockup({ product = false }: { product?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3" aria-label={product ? "Adfocate KOCmax" : "Adfocate"} role="img">
      <img src="/brand/adfocate-logo-color.png" alt="" width={124} height={32} className="block h-auto w-[124px]" />
      {product && (
        <span aria-hidden className="border-l-2 border-[#8CC63F] pl-3 text-[15px] font-bold leading-none text-[#141414]">
          KOC<span className="text-[#C4007A]">max</span>
        </span>
      )}
    </span>
  );
}
