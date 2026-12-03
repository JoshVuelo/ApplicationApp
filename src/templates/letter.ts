import type { CoverLetter, Profile } from "../lib/data";
import { esc, page, theme } from "./shared";

export function letterHtml(letter: CoverLetter, profile: Profile, title?: string): string {
  const cv = profile.candidate.cv;
  const name = profile.candidate.signatureName || cv?.name || "";
  const contact = [profile.candidate.address || cv?.contact.location, cv?.contact.phone, cv?.contact.email, cv?.contact.linkedin]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  const date = new Date().toLocaleDateString(letter.language === "de" ? "de-DE" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const place = `Frankfurt am Main, ${date}`;

  const css = `
.head { border-bottom: 2px solid ${theme.accent}; padding-bottom: 6mm; margin-bottom: 12mm; }
.name { font-family: ${theme.heading}; font-size: 24pt; font-weight: 600; color: ${theme.accent}; margin: 0; }
.contact { color: ${theme.muted}; font-size: 9pt; margin-top: 2mm; }
.recipient { margin-bottom: 10mm; }
.date { text-align: right; margin-bottom: 8mm; color: ${theme.muted}; }
.subject { font-weight: 600; margin-bottom: 6mm; }
p { margin: 0 0 3.5mm; text-align: left; }
.closing { margin-top: 6mm; }
.signature { margin-top: 12mm; font-family: ${theme.heading}; font-size: 13pt; }`;

  const body = `<div class="sheet">
  <div class="head"><h1 class="name">${esc(name)}</h1><div class="contact">${contact}</div></div>
  <div class="recipient">${letter.recipient.map((l) => `<div>${esc(l)}</div>`).join("")}</div>
  <div class="date">${esc(place)}</div>
  <div class="subject">${esc(letter.subject)}</div>
  <p>${esc(letter.salutation)}</p>
  ${letter.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}
  <p class="closing">${esc(letter.closing)}</p>
  <div class="signature">${esc(name)}</div>
</div>`;
  return page(title ?? `Cover Letter - ${name}`, css, body);
}
