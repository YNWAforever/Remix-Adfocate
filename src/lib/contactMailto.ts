import { legacyContact } from "@/data/legacyAdfocateContent";

/** Builds a mailto: link to the published business inbox. Nothing is sent or stored by this site. */
export function buildContactMailto(input: { topic: string; name: string; company: string; email: string; message: string }): string {
  const subject = `[${input.topic}] ${input.company || input.name}`.trim();
  const body = [
    `${input.name}${input.company ? ` · ${input.company}` : ""}`,
    input.email,
    "",
    input.message,
  ].join("\n");
  return `mailto:${legacyContact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
