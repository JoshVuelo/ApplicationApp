import type { Profile, StructuredCv } from "../../supabase/functions/_shared/types.ts";

export function esc(s: string | undefined | null): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Design tokens taken from her InDesign/Illustrator PDFs (Liberation Sans = metric-compatible Arial). */
export const theme = {
  font: "'Liberation Sans', Arial, 'Helvetica Neue', Helvetica, sans-serif",
  ink: "#060c16", // headings
  text: "#222222",
  rule: "#637666", // green-grey rules
  muted: "#444",
};

/** Page size. Her originals are US Letter; A4 is the German standard. */
export const PAGE = { css: "A4", width: "210mm", height: "297mm" };

export function page(title: string, css: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: ${PAGE.css}; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${theme.font}; color: ${theme.text}; font-size: 9.3pt; line-height: 1.32;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { width: ${PAGE.width}; height: ${PAGE.height}; padding: 10mm 15mm 10mm 15mm; margin: 0 auto; background: #fff;
  overflow: hidden; position: relative; }
@media screen { body { background: #e9eaec; } .sheet { margin: 12px auto; box-shadow: 0 2px 12px rgba(0,0,0,.15); } }
h1.name { font-size: 27pt; font-weight: 700; color: ${theme.ink}; margin: 3mm 0 0; letter-spacing: -0.2pt; }
.headline { font-size: 13.5pt; color: ${theme.ink}; margin: 1.5mm 0 0; }
.rule { border: 0; border-top: 1.4pt solid ${theme.rule}; margin: 0; }
.thin { border: 0; border-top: 0.6pt solid ${theme.rule}; margin: 0; }
h2 { font-size: 14pt; font-weight: 700; text-transform: uppercase; color: ${theme.ink}; margin: 0; letter-spacing: 0.2pt; }
.kv { display: flex; justify-content: space-between; gap: 2mm; font-size: 8.3pt; }
.kv span:last-child { text-align: right; }
.header { display: grid; grid-template-columns: 1fr 52mm; column-gap: 7mm; }
.photo-wrap { display: flex; flex-direction: column; align-items: center; position: relative; }
.photo { width: 31mm; height: 31mm; border-radius: 50%; object-fit: cover; display: block; }
.flags { position: absolute; bottom: -1mm; left: 0; right: 0; display: flex; justify-content: space-between; }
.flags img { width: 9mm; height: auto; display: block; }
.contact { display: grid; grid-template-columns: 1fr 1.2fr 1fr; text-align: center; }
.contact h2 { text-align: left; padding: 2mm 0 1.5mm; }
.contact h2.c { text-align: center; } .contact h2.r { text-align: right; }
.contact div { font-size: 8.3pt; display: flex; align-items: center; justify-content: center; padding: 2.5mm 0; }
${css}
</style></head><body>${body}</body></html>`;
}

/** "Label: value" -> two columns; plain text -> one. */
export function kvRow(item: string): string {
  const i = item.indexOf(":");
  if (i > 0 && i < 40 && i < item.length - 1) {
    return `<div class="kv"><span>${esc(item.slice(0, i + 1))}</span><span>${esc(item.slice(i + 1).trim())}</span></div>`;
  }
  return `<div class="item">${esc(item)}</div>`;
}

export function headerHtml(cv: StructuredCv, profile: Pick<Profile, "candidate">, headline?: string): string {
  const photo = profile.candidate.photo;
  const flags = profile.candidate.flags ?? [];
  return `<div class="name-block"><h1 class="name">${esc(cv.name)}</h1><div class="headline">${esc(headline ?? cv.headline)}</div></div>
  <div class="photo-wrap">${photo ? `<img class="photo" src="${photo}" alt="">` : ""}${
    flags.length ? `<div class="flags">${flags.map((f) => `<img src="${f}" alt="">`).join("")}</div>` : ""
  }</div>`;
}

export function contactHtml(cv: StructuredCv): string {
  const address = (cv.contact.location ?? "").split(/,\s*|\n/).map(esc).join("<br>");
  return `<hr class="rule"><div class="contact">
    <h2>Phone</h2><h2 class="c">Address</h2><h2 class="r">E-mail</h2>
  </div><hr class="rule"><div class="contact">
    <div>${esc(cv.contact.phone)}</div><div>${address}</div><div>${esc(cv.contact.email)}</div>
  </div><hr class="rule">`;
}
