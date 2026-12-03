export function esc(s: string | undefined | null): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Design tokens. Placeholder look until the InDesign/Illustrator exports are matched:
 * change fonts/colors here and the layout in letter.ts / cv.ts.
 */
export const theme = {
  fontUrl:
    "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap",
  heading: "'Source Serif 4', Georgia, serif",
  body: "'Inter', 'Helvetica Neue', Arial, sans-serif",
  accent: "#1f4e5f",
  text: "#1d1d1f",
  muted: "#5f6368",
};

export function page(title: string, css: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="${theme.fontUrl}">
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${theme.body}; color: ${theme.text}; font-size: 10.5pt; line-height: 1.5;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { width: 210mm; min-height: 297mm; padding: 20mm 22mm; margin: 0 auto; background: #fff; }
@media screen { body { background: #e9eaec; } .sheet { margin: 12px auto; box-shadow: 0 2px 12px rgba(0,0,0,.15); } }
${css}
</style></head><body>${body}</body></html>`;
}
