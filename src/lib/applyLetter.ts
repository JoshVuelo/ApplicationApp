// Cover letter for the apply flow: her template with only company, role and salutation swapped,
// drawn onto the "letter base" PDF (her header design) so the result matches the template exactly.
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { ApplyProfile, CoverLetter, Job, LetterTemplate } from "../../supabase/functions/_shared/types.ts";

export interface LetterVars {
  company: string;
  role: string;
  salutation_name: string;
}

/** "Recruiter (m/w/d)" -> "Recruiter". Keeps the title as the posting writes it otherwise. */
export function cleanRole(title: string): string {
  return title
    .replace(/\s*[([]\s*(m|w|f|d|x|gn|all genders?)(\s*[/|,]\s*(m|w|f|d|x|gn|div))*\s*[)\]]/gi, "")
    .replace(/\s+-\s*$/, "")
    .trim();
}

export function defaultVars(job: Pick<Job, "title" | "company">): LetterVars {
  const company = job.company.trim();
  return { company, role: cleanRole(job.title), salutation_name: `${company} Hiring Team` };
}

export function fill(text: string, vars: LetterVars): string {
  return text.replace(/\{\{\s*(company|role|salutation_name)\s*\}\}/g, (_, k: keyof LetterVars) => vars[k]);
}

export function letterFromTemplate(t: LetterTemplate, vars: LetterVars): CoverLetter {
  return {
    language: "en",
    recipient: [vars.company],
    subject: fill(t.subject, vars),
    salutation: fill(t.salutation, vars),
    paragraphs: t.paragraphs.map((p) => fill(p, vars)),
    closing: fill(t.closing, vars),
  };
}

/** Lines for one paragraph at the given width. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[][] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[][] = [];
  let line: string[] = [];
  for (const w of words) {
    const next = [...line, w];
    if (line.length && measure(next.join(" ")) > width) {
      lines.push(line);
      line = [w];
    } else line = next;
  }
  if (line.length) lines.push(line);
  return lines;
}

// Layout measured from her template PDF (A4, points, measured from the top edge).
const L = {
  x: 42.63,
  right: 552.9,
  ruleX: 42.75,
  ruleRight: 552.75,
  subjectBaseline: 219.75,
  subjectSize: 12,
  thinRuleTop: 231,
  salutationBaseline: 251.25,
  bodySize: 10,
  lineHeight: 13.125,
  paragraphStep: 24.75, // last line of a paragraph to first line of the next
  ruleAfterBody: 15,
  closingAfterBody: 36,
  thinAfterBody: 47.25,
  signatureAfterBody: 68.25,
  bottomMargin: 28,
};
const INK = rgb(0.0235, 0.0471, 0.0863);
const TEXT = rgb(0.133, 0.133, 0.133);
const RULE = rgb(0.3882, 0.4627, 0.4);

export interface RenderedLetter {
  bytes: Uint8Array;
  /** True when the text runs past the page: shorten the letter before using it. */
  overflow: boolean;
}

export async function renderLetterPdf(
  letter: CoverLetter,
  signatureName: string,
  baseBytes: ArrayBuffer | Uint8Array,
  fonts: { regular: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array },
): Promise<RenderedLetter> {
  const doc = await PDFDocument.load(baseBytes);
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const page = doc.getPage(0);
  const H = page.getHeight();
  const width = L.right - L.x;

  const text = (s: string, top: number, font: PDFFont, size: number, color = TEXT, x = L.x) =>
    page.drawText(s, { x, y: H - top, font, size, color });
  const rule = (top: number, thickness: number) =>
    page.drawRectangle({ x: L.ruleX, y: H - top - thickness, width: L.ruleRight - L.ruleX, height: thickness, color: RULE });

  text(letter.subject, L.subjectBaseline, bold, L.subjectSize, INK);
  rule(L.thinRuleTop, 0.75);
  text(letter.salutation, L.salutationBaseline, regular, L.bodySize);

  let baseline = L.salutationBaseline;
  for (const para of letter.paragraphs.filter((p) => p.trim())) {
    baseline += L.paragraphStep - L.lineHeight;
    const lines = wrap(para, width, (s) => regular.widthOfTextAtSize(s, L.bodySize));
    lines.forEach((words, i) => {
      baseline += L.lineHeight;
      drawLine(page, words, i < lines.length - 1, L.x, H - baseline, width, regular, L.bodySize);
    });
  }

  rule(baseline + L.ruleAfterBody, 0.75);
  text(letter.closing, baseline + L.closingAfterBody, bold, 12, INK);
  rule(baseline + L.thinAfterBody, 0.75);
  const sigTop = baseline + L.signatureAfterBody;
  text(signatureName, sigTop, bold, 12, INK);

  doc.setTitle(letter.subject);
  doc.setAuthor(signatureName);
  doc.setCreator("Frankfurt job dashboard");
  return { bytes: await doc.save(), overflow: sigTop > H - L.bottomMargin };
}

/** Draws one line, justified (extra space spread over the gaps) unless it is a paragraph's last line. */
function drawLine(page: PDFPage, words: string[], justify: boolean, x: number, y: number, width: number, font: PDFFont, size: number) {
  if (!justify || words.length < 2) {
    page.drawText(words.join(" "), { x, y, font, size, color: TEXT });
    return;
  }
  const wordsWidth = words.reduce((sum, w) => sum + font.widthOfTextAtSize(w, size), 0);
  const gap = (width - wordsWidth) / (words.length - 1);
  let cx = x;
  for (const w of words) {
    page.drawText(w, { x: cx, y, font, size, color: TEXT });
    cx += font.widthOfTextAtSize(w, size) + gap;
  }
}

/** "Mark these fields TODO" helper: every profile path whose value still starts with TODO. */
export function profileGaps(p: unknown, path = ""): string[] {
  if (typeof p === "string") return /^TODO/i.test(p.trim()) || / \(TODO/i.test(p) ? [path] : [];
  if (Array.isArray(p)) return p.flatMap((v, i) => profileGaps(v, `${path}[${i}]`));
  if (p && typeof p === "object")
    return Object.entries(p).flatMap(([k, v]) => profileGaps(v, path ? `${path}.${k}` : k));
  return [];
}

export interface ApplyPromptInput {
  job: Pick<Job, "id" | "title" | "company" | "url" | "source" | "sources" | "location">;
  profile: ApplyProfile;
  files: { cv: string; letter: string; references?: string | null; expires_at: string };
  fileNames: { cv: string; letter: string; references?: string };
  letter: CoverLetter;
}

/** The message Josh pastes into Claude Desktop. It carries everything the apply-job skill needs. */
export function applyPrompt({ job, profile, files, fileNames, letter }: ApplyPromptInput): string {
  const platforms = (job.sources?.length ? job.sources : [job.source]).join(", ");
  const gaps = profileGaps(profile);
  return `Use the apply-job skill to fill this application in Edge. Stop before Submit.

JOB
- Title: ${job.title}
- Company: ${job.company}
- Location: ${job.location}
- Posting: ${job.url || "(no link stored: ask me for it)"}
- Found on: ${platforms}
- Dashboard job id: ${job.id}

FILES (private links, valid until ${new Date(files.expires_at).toLocaleString("en-GB")})
- CV: ${fileNames.cv}
  ${files.cv}
- Cover letter ("${letter.subject}"): ${fileNames.letter}
  ${files.letter}
${files.references ? `- References / letter of recommendation: ${fileNames.references ?? "References.pdf"}\n  ${files.references}\n  (upload it wherever the portal has a references, recommendation or "other documents" field)\n` : ""}
COVER LETTER TEXT (for portals that want it pasted instead of uploaded)
${[letter.salutation, ...letter.paragraphs, letter.closing, profile.personal.firstName + " " + profile.personal.lastName].join("\n\n")}
${gaps.length ? `\nPROFILE GAPS (ask me if a form needs one of these): ${gaps.join(", ")}\n` : ""}
MASTER PROFILE
\`\`\`json
${JSON.stringify(profile, null, 1)}
\`\`\``;
}
