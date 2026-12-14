export const editTargets = {
  shorten: [""],
  translate: ["English", "Traditional Chinese", "Simplified Chinese", "Cantonese", "Japanese", "Korean", "Spanish", "French"],
  tone: ["Conversational", "Professional", "Warm", "Playful", "Confident"],
  platform: ["Instagram", "Xiaohongshu", "TikTok", "Threads", "Facebook", "LinkedIn"],
} as const;

export type DraftAction = keyof typeof editTargets;
export type DraftRequest = {
  requestId: string;
  threadId: string;
  revision: number;
  action: DraftAction;
  target: string;
  passage: string;
  instruction: string;
  locale?: "zh-HK" | "en";
};
export type DraftProposal = {suggestion:string};

export const sectionLimit = 3000;
