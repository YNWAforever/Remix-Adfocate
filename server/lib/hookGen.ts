/** Deterministic 5-angle content-hook baseline for the Creator Copilot Hook Generator.
 *  Pure, no I/O. The AI layer (llm.ts enhanceHooks) optionally rewrites these. */

export type HookAngle = "問題式" | "好奇式" | "優惠式" | "體驗式" | "對比式";
export type Hook = { angle: HookAngle; text: string };

export type BuildHooksInput = {
  title: string;
  description: string | null; // carried for the AI layer; unused in the baseline
  category: string | null;
  creatorNiche: string | null;
};

const FALLBACK_CAT = "這個範疇";
const FALLBACK_PAIN = "選錯產品";

/** Always returns exactly 5 hooks (one per angle, fixed order). */
export function buildHooks(input: BuildHooksInput): Hook[] {
  const topic = input.title;
  const cat = input.category ?? input.creatorNiche ?? FALLBACK_CAT;
  const catPain = input.category ? `選錯${input.category}產品` : FALLBACK_PAIN;
  return [
    { angle: "問題式", text: `還在為${catPain}而煩惱嗎？「${topic}」或許能幫到你` },
    { angle: "好奇式", text: `原來「${topic}」可以這樣玩，看到最後你會有驚喜` },
    { angle: "優惠式", text: `${cat}控注意⚠️ 這次「${topic}」不容錯過` },
    { angle: "體驗式", text: `我親身試用了「${topic}」，一次告訴你真實感受` },
    { angle: "對比式", text: `試過才知道，「${topic}」和你平時用的差多遠？` },
  ];
}
