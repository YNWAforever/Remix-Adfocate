import type { LocalizedText } from "./legacyAdfocateContent";

export type CredentialCase = { id: string; client: LocalizedText; work: LocalizedText };

/**
 * Past work from the Adfocate Credential 2025 deck, pages 3 to 6. Clients stay unnamed until each
 * one has cleared public use (Brand Guideline v1.5 p.20). No results, rankings or product names.
 */
export const credentialCases: CredentialCase[] = [
  { id: "retail", client: { en: "Retail giant", zh: "大型零售商" },
    work: { en: "KOL, micro-influencer and KOC seeding to bring shoppers to more than 300 branches.", zh: "以 KOL、微型網紅及 KOC 內容，為超過 300 間分店帶動人流。" } },
  { id: "rewards-app", client: { en: "Customer rewards club", zh: "顧客獎賞會" },
    work: { en: "Launch support for a digital-first rewards app: social posts, targeted ads, influencers, app and website content.", zh: "支援數碼獎賞會應用程式推出，包括社交帖文、定向廣告、網紅合作、應用程式及網站內容。" } },
  { id: "beauty-home", client: { en: "Beauty and household group", zh: "美妝及家居清潔產品集團" },
    work: { en: "Influencer content to raise awareness of the brands and their products.", zh: "以網紅內容提升旗下品牌及產品的認知。" } },
  { id: "milk-powder", client: { en: "Milk powder brand", zh: "奶粉品牌" },
    work: { en: "A full-funnel plan across YouTube video, Google Display and Facebook ads, with KOLs and micro-influencers carrying the conversation.", zh: "整合 YouTube 影片、Google 多媒體廣告及 Facebook 廣告，並由 KOL 及微型網紅帶動討論。" } },
];
