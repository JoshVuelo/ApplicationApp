import type { CoverLetter, Profile } from "../lib/data";
import type { StructuredCv } from "../../supabase/functions/_shared/types.ts";
import { contactHtml, esc, headerHtml, kvRow, page, theme } from "./shared";

const EMPTY_CV: StructuredCv = {
  name: "",
  headline: "",
  personal: [],
  contact: {},
  summary: "",
  experience: [],
  education: [],
  skills: [],
  languages: [],
  extras: [],
};

/** Personal-info rows shown on the letter (her design shows only these two). */
const LETTER_PERSONAL = /^(date of birth|place of birth)/i;

export function letterHtml(letter: CoverLetter, profile: Profile, title?: string): string {
  const cv = profile.candidate.cv ?? { ...EMPTY_CV, name: profile.candidate.signatureName };
  const name = profile.candidate.signatureName || cv.name;
  const personal = cv.personal.filter((p) => LETTER_PERSONAL.test(p));

  const css = `
.top { display: grid; grid-template-columns: 1fr 52mm; column-gap: 7mm; }
.personal h2 { padding: 2mm 0 1.5mm; }
.personal .rows { padding-top: 2mm; display: flex; flex-direction: column; gap: 1mm; }
.subject { font-size: 12pt; font-weight: 700; color: ${theme.ink}; padding: 5mm 0 2.5mm; }
.body { padding-top: 3.5mm; font-size: 10pt; line-height: 1.32; }
.body p { margin: 0 0 4mm; text-align: justify; }
.closing, .signature { font-size: 12pt; font-weight: 700; color: ${theme.ink}; padding: 3mm 0 2.5mm; }`;

  const body = `<div class="sheet">
  <div class="header">${headerHtml({ ...cv, name }, profile)}</div>
  <div class="top">
    <div>${contactHtml(cv)}</div>
    <div class="personal">
      <hr class="rule"><h2>Personal Info</h2><hr class="thin">
      <div class="rows">${personal.map(kvRow).join("")}</div>
      <hr class="rule" style="margin-top:2.5mm">
    </div>
  </div>
  <div class="subject">${esc(letter.subject)}</div>
  <hr class="thin">
  <div class="body">
    <p>${esc(letter.salutation)}</p>
    ${letter.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}
  </div>
  <hr class="rule">
  <div class="closing">${esc(letter.closing)}</div>
  <hr class="thin">
  <div class="signature">${esc(name)}</div>
</div>`;
  return page(title ?? `Cover Letter - ${name}`, css, body);
}
