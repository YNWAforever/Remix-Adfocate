import { describe, expect, it } from "vitest";
import { contactWhatsappHref, WHATSAPP_MESSAGES } from "./contactWhatsapp";

describe("public WhatsApp link", () => {
  it("opens the Adfocate channel with a message that names the topic", () => {
    for (const topic of ["creator", "brand"] as const) for (const lang of ["en", "zh"] as const) {
      const url = new URL(contactWhatsappHref(topic, lang));
      expect(url.origin + url.pathname).toBe("https://wa.me/85298551450");
      expect(url.searchParams.get("text")).toBe(WHATSAPP_MESSAGES[topic][lang]);
    }
  });

  it("gives every topic and language its own wording, so a chat flow can tell them apart", () => {
    const all = Object.values(WHATSAPP_MESSAGES).flatMap(message => [message.en, message.zh]);
    expect(new Set(all).size).toBe(all.length);
  });
});
