import type { CvEntry, StructuredCv } from "../../supabase/functions/_shared/types.ts";
import { esc, page, theme } from "./shared";

function entry(e: CvEntry): string {
  const dates = [e.start, e.end].filter(Boolean).join(" – ");
  return `<div class="entry">
  <div class="entry-head"><span class="role">${esc(e.role)}</span><span class="dates">${esc(dates)}</span></div>
  <div class="org">${esc([e.organization, e.location].filter(Boolean).join(", "))}</div>
  ${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
</div>`;
}

export function cvHtml(cv: StructuredCv, title = "CV"): string {
  const c = cv.contact;
  const contact = [c.location, c.phone, c.email, c.linkedin, c.website].filter(Boolean).map(esc).join(" · ");
  const css = `
.sheet { padding: 16mm 18mm; }
.name { font-family: ${theme.heading}; font-size: 26pt; font-weight: 600; color: ${theme.accent}; margin: 0; }
.headline { font-size: 12pt; margin-top: 1mm; }
.contact { color: ${theme.muted}; font-size: 9pt; margin: 2mm 0 6mm; }
h2 { font-family: ${theme.heading}; font-size: 12.5pt; color: ${theme.accent}; border-bottom: 1px solid #cfd8dc;
  padding-bottom: 1mm; margin: 6mm 0 3mm; }
.summary { margin: 0; }
.entry { margin-bottom: 4mm; break-inside: avoid; }
.entry-head { display: flex; justify-content: space-between; gap: 4mm; }
.role { font-weight: 600; }
.dates, .org { color: ${theme.muted}; font-size: 9.5pt; }
ul { margin: 1.5mm 0 0; padding-left: 4.5mm; }
li { margin-bottom: 0.8mm; }
.tags { display: flex; flex-wrap: wrap; gap: 1.5mm; }
.tag { border: 1px solid #cfd8dc; border-radius: 3px; padding: 0.4mm 2mm; font-size: 9pt; }`;
  const body = `<div class="sheet">
  <h1 class="name">${esc(cv.name)}</h1>
  ${cv.headline ? `<div class="headline">${esc(cv.headline)}</div>` : ""}
  <div class="contact">${contact}</div>
  ${cv.summary ? `<h2>Profile</h2><p class="summary">${esc(cv.summary)}</p>` : ""}
  ${cv.experience.length ? `<h2>Experience</h2>${cv.experience.map(entry).join("")}` : ""}
  ${cv.education.length ? `<h2>Education</h2>${cv.education.map(entry).join("")}` : ""}
  ${cv.skills.length ? `<h2>Skills</h2><div class="tags">${cv.skills.map((s) => `<span class="tag">${esc(s)}</span>`).join("")}</div>` : ""}
  ${cv.languages.length ? `<h2>Languages</h2><p>${cv.languages.map(esc).join(" · ")}</p>` : ""}
  ${cv.extras
    .filter((x) => x.items.length)
    .map((x) => `<h2>${esc(x.title)}</h2><ul>${x.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`)
    .join("")}
</div>`;
  return page(title, css, body);
}
