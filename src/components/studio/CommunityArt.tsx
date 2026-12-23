import type { ReactElement } from "react";

/** Quiet drawings for the ideas that have no photo yet, keyed by idea id. One small brand accent each. */
const K = "#141414", S = "#6B6B6A", C = "#CFCFCD", W = "#FFFFFF", M = "#C4007A";

const ART: Record<string, ReactElement> = {
  // A corner of a small flat: pendant lamp, plant, stool
  "typhoon-day": <>
    <path d="M22 26h96v92H22z" fill={W}/><path d="M70 26v92M22 72h96" stroke={C} strokeWidth="6"/><path d="M36 40l-8 16M58 46l-8 16M94 38l-8 16M108 84l-8 16M50 88l-8 16M88 92l-8 16" stroke={S} strokeWidth="4" strokeLinecap="round"/>
    <path d="M160 134c-30-6-44-26-42-50 26 4 42 22 42 50z" fill={S}/><path d="M160 130c-10-32-2-58 22-74 14 26 6 56-22 74z" fill={K}/><path d="M160 136c8-28 28-40 56-38-2 26-24 40-56 38z" fill={S}/>
    <path d="M132 138h58l-7 40h-44z" fill={W}/><path d="M128 132h66v11h-66z" fill={M}/>
    <rect x="104" y="178" width="116" height="12" rx="6" fill={K}/><path d="M120 190l-8 44M204 190l8 44" stroke={K} strokeWidth="8" strokeLinecap="round"/>
  </>,
  // School bag and water bottle
  "school-bag": <>
    <path d="M94 50c0-20 10-32 26-32s26 12 26 32" fill="none" stroke={K} strokeWidth="10"/>
    <rect x="188" y="112" width="32" height="84" rx="10" fill={C}/><rect x="193" y="96" width="22" height="18" rx="4" fill={K}/>
    <path d="M52 92c0-32 22-52 52-52h32c30 0 52 20 52 52v114c0 10-7 16-16 16H68c-9 0-16-6-16-16z" fill={S}/>
    <path d="M52 108c-16 4-24 14-24 30v44c0 8 6 12 12 12h12z" fill={K}/>
    <rect x="74" y="130" width="92" height="72" rx="12" fill={W}/><path d="M74 152h92" stroke={S} strokeWidth="6"/><rect x="112" y="145" width="16" height="24" rx="5" fill={M}/>
    <rect x="98" y="92" width="44" height="18" rx="4" fill={W}/>
  </>,
  // Rain boots by a closed umbrella
  "rainy-saturday": <>
    <path d="M192 30v24" stroke={K} strokeWidth="6" strokeLinecap="round"/><path d="M192 48c14 42 20 82 14 120h-28c-6-38 0-78 14-120z" fill={S}/><path d="M192 48v120" stroke={C} strokeWidth="4"/><path d="M192 168v34c0 14 18 14 18 2" fill="none" stroke={K} strokeWidth="7" strokeLinecap="round"/>
    <path d="M30 74h46v92c22 4 38 14 38 32v10H30z" fill={K}/><path d="M30 74h46v14H30z" fill={M}/><path d="M26 206h92v12H26z" fill={C}/>
    <path d="M72 58h46v96c22 4 38 14 38 32v10H72z" fill={S}/><path d="M72 58h46v14H72z" fill={W}/><path d="M68 194h92v12H68z" fill={K}/>
  </>,
  // Shop cat on a cardboard box
  "shop-cat": <>
    <path d="M168 172c34 4 44-18 36-38" fill="none" stroke={K} strokeWidth="14" strokeLinecap="round"/>
    <path d="M120 84c40 0 58 36 58 94H62c0-58 18-94 58-94z" fill={K}/><path d="M76 76L72 24l30 22h36l30-22-4 52c0 26-18 42-44 42S76 102 76 76z" fill={K}/>
    <ellipse cx="102" cy="74" rx="8" ry="9" fill={W}/><ellipse cx="138" cy="74" rx="8" ry="9" fill={W}/><path d="M102 67v14M138 67v14" stroke={K} strokeWidth="5" strokeLinecap="round"/>
    <path d="M114 90h12l-6 7z" fill={C}/><path d="M62 86l22 3M62 98l22-2M178 86l-22 3M178 98l-22-2" stroke={C} strokeWidth="3" strokeLinecap="round"/>
    <path d="M88 116c18 10 46 10 64 0" fill="none" stroke={M} strokeWidth="8" strokeLinecap="round"/>
    <path d="M34 176h172v58H34z" fill={C}/><path d="M106 176h28v26h-28z" fill={W}/><path d="M52 216h30" stroke={S} strokeWidth="6" strokeLinecap="round"/>
  </>,
  // A ball and a feather wand
  "new-toy": <>
    <circle cx="92" cy="156" r="58" fill={S}/><path d="M42 128c30 22 70 30 106 10M36 168c34 24 78 26 110 2M80 100c-14 34-14 78 6 112" fill="none" stroke={W} strokeWidth="6" strokeLinecap="round"/>
    <path d="M146 178c22 26 50 26 70 12" fill="none" stroke={S} strokeWidth="5" strokeLinecap="round"/>
    <path d="M214 26L150 82" stroke={K} strokeWidth="8" strokeLinecap="round"/><path d="M150 82c-6 10-8 18-8 28" fill="none" stroke={C} strokeWidth="4"/>
    <path d="M142 106c-22 4-32 18-32 36 20 0 34-12 32-36z" fill={K}/><path d="M142 106c4 20 16 30 34 30-2-20-14-32-34-30z" fill={M}/>
  </>,
};

export function CommunityArt({ id }: { id: string }) {
  return <svg viewBox="0 0 240 240" aria-hidden="true" focusable="false">{ART[id]}</svg>;
}
