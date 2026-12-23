import { legacyContact, localized, type ContentLang, type LocalizedText } from "@/data/legacyAdfocateContent";

export type WhatsappTopic = "creator" | "brand";

/**
 * The visitor's first message, one per topic. Adfocate's WOZTELL channel can match these words to
 * start the right chat flow, so change the WOZTELL keywords whenever this wording changes.
 */
export const WHATSAPP_MESSAGES: Record<WhatsappTopic, LocalizedText> = {
  creator: { en: "Hi Adfocate, I have a creator question", zh: "你好 Adfocate，我有創作者查詢" },
  brand: { en: "Hi Adfocate, I have a brand enquiry", zh: "你好 Adfocate，我有品牌合作查詢" },
};

/** Click-to-chat link. Nothing is sent until the visitor presses Send in WhatsApp. */
export function contactWhatsappHref(topic: WhatsappTopic, lang: ContentLang): string {
  return `https://wa.me/${legacyContact.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(localized(WHATSAPP_MESSAGES[topic], lang))}`;
}
