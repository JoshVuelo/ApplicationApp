import type { CvEntry, Profile, StructuredCv } from "../../supabase/functions/_shared/types.ts";
import { contactHtml, esc, headerHtml, kvRow, page, theme } from "./shared";

function entry(e: CvEntry, i: number): string {
  const dates = [e.start, e.end].filter(Boolean).join(" - ");
  const title = `${esc(e.role)}${dates ? ` (${esc(dates)})` : ""}${e.organization ? ` | ${esc(e.organization)}` : ""}`;
  return `${i > 0 ? '<hr class="thin">' : ""}<div class="entry">
  <div class="role">${title}</div>
  ${e.location ? `<div class="loc">${esc(e.location)}</div>` : ""}
  ${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
</div>`;
}

function eduEntry(e: CvEntry, i: number): string {
  const dates = [e.start, e.end].filter(Boolean).join(" - ");
  return `${i > 0 ? '<hr class="thin">' : ""}<div class="entry">
  <div class="role">${esc(e.organization || e.role)}${dates ? ` (${esc(dates)})` : ""}</div>
  ${[e.organization ? e.role : "", ...e.bullets].filter(Boolean).map((l) => `<div class="loc">${esc(l)}</div>`).join("")}
</div>`;
}

function side(title: string, body: string): string {
  return `<section class="side"><h2>${esc(title)}</h2><hr class="thin"><div class="side-body">${body}</div></section>`;
}

/** Labels follow the CV's language: German if the headline/sections look German. */
function labels(cv: StructuredCv) {
  const de = /[äöüß]|Berufserfahrung|Expertin|Kenntnisse/i.test(`${cv.headline} ${cv.summary}`);
  return de
    ? { exp: "Berufserfahrung", edu: "Ausbildung", personal: "Persönliches", lang: "Sprachen", skills: "Key Skills", profile: "Profil" }
    : { exp: "Work Experience", edu: "Educational History", personal: "Personal Info", lang: "Languages", skills: "Key Skills", profile: "Profile" };
}

export function cvHtml(cv: StructuredCv, title = "CV", profile: Pick<Profile, "candidate"> = { candidate: { cvText: "", cv, signatureName: "", address: "" } }): string {
  const L = labels(cv);
  const css = `
.layout { display: grid; grid-template-columns: 1fr 52mm; column-gap: 7mm; }
.main h2 { padding: 4mm 0 1.5mm; }
.main .entry { padding: 2.6mm 0; }
.role { font-weight: 700; color: ${theme.ink}; font-size: 10pt; }
.loc { font-size: 8.6pt; margin-top: 0.5mm; }
ul { margin: 2mm 0 0; padding-left: 3.5mm; font-size: 8.6pt; text-align: justify; }
li { margin-bottom: 0.3mm; }
.side { margin-top: 4mm; }
.side h2 { padding-bottom: 1mm; }
.side-body { padding-top: 2mm; display: flex; flex-direction: column; gap: 2.2mm; }
.side .kv { font-size: 8.3pt; }
.side .lang .kv span:first-child { font-weight: 700; }
.item { font-size: 8.3pt; font-weight: 700; color: ${theme.ink}; }
.para { font-size: 8.6pt; text-align: justify; }
.summary { font-size: 8.6pt; text-align: justify; padding-top: 2mm; }`;

  const languages = cv.languages.map(kvRow).join("");
  const LAST = /award|auszeichnung/i; // her layout puts awards after key skills
  const renderExtras = (list: StructuredCv["extras"]) => list
    .filter((x) => x.items.length)
    .map((x) =>
      side(
        x.title,
        x.items.length === 1 && x.items[0].length > 60 ? `<div class="para">${esc(x.items[0])}</div>` : x.items.map(kvRow).join(""),
      ),
    )
    .join("");

  const body = `<div class="sheet">
  <div class="header">${headerHtml(cv, profile)}</div>
  <div class="layout">
    <div class="main">
      ${contactHtml(cv)}
      ${cv.summary ? `<div class="summary">${esc(cv.summary)}</div>` : ""}
      <h2>${L.exp}</h2><hr class="rule">
      ${cv.experience.map(entry).join("")}
      ${cv.education.length ? `<hr class="rule"><h2>${L.edu}</h2><hr class="rule">${cv.education.map(eduEntry).join("")}` : ""}
    </div>
    <aside>
      ${cv.personal.length ? `<hr class="rule" style="margin-top:3mm">${side(L.personal, cv.personal.map(kvRow).join("")).replace('class="side"', 'class="side first"')}` : ""}
      ${cv.languages.length ? side(L.lang, `<div class="lang">${languages}</div>`) : ""}
      ${renderExtras(cv.extras.filter((x) => !LAST.test(x.title)))}
      ${cv.skills.length ? side(L.skills, cv.skills.map((s) => `<div class="item">${esc(s)}</div>`).join("")) : ""}
      ${renderExtras(cv.extras.filter((x) => LAST.test(x.title)))}
    </aside>
  </div>
</div>`;
  return page(title, css, body);
}
