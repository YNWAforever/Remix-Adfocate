import { MessageCircle } from "lucide-react";
import { legacyContact } from "@/data/legacyAdfocateContent";
import { useI18n } from "@/lib/i18n";
import { contactWhatsappHref, type WhatsappTopic } from "@/lib/contactWhatsapp";
import { useStudioText } from "./StudioPrimitives";

/** Opens Adfocate's WhatsApp channel, with the number written out where there is room for it. */
export function WhatsappLink({ topic, className = "s-btn", showNumber = false }: { topic: WhatsappTopic; className?: string; showNumber?: boolean }) {
  const tx = useStudioText();
  const { lang } = useI18n();
  return <a className={className} href={contactWhatsappHref(topic, lang)} target="_blank" rel="noreferrer">
    <MessageCircle size={17} aria-hidden/>{showNumber ? `WhatsApp ${legacyContact.whatsapp}` : tx("WhatsApp 查詢", "WhatsApp us")}
  </a>;
}
