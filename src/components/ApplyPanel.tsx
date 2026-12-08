import { useEffect, useMemo, useState } from "react";
import { callFunction } from "../lib/supabase";
import type { ApplicationDocs, Job, Profile } from "../lib/data";
import { applyPrompt, defaultVars, letterFromTemplate, profileGaps, renderLetterPdf, type LetterVars } from "../lib/applyLetter";

interface Props {
  job: Job;
  profile: Profile;
  /** A tailored letter written earlier with "Write tailored letter", if any. */
  docs: ApplicationDocs | null;
  onApplied: () => void;
}

interface Staged {
  prompt: string;
  letterUrl: string;
  overflow: boolean;
}

let fontCache: Promise<{ regular: ArrayBuffer; bold: ArrayBuffer }> | null = null;
function loadFonts() {
  fontCache ??= Promise.all(
    ["/fonts/LiberationSans-Regular.ttf", "/fonts/LiberationSans-Bold.ttf"].map((u) =>
      fetch(u).then((r) => {
        if (!r.ok) throw new Error(`Could not load ${u}`);
        return r.arrayBuffer();
      }),
    ),
  ).then(([regular, bold]) => ({ regular, bold }));
  return fontCache;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();

/**
 * Prepares everything the apply-job skill needs: the cover letter PDF, private links to it and her CV,
 * and a message to paste into Claude Desktop. Marks the job applied only after she confirms.
 */
export function ApplyPanel({ job, profile, docs, onApplied }: Props) {
  const [open, setOpen] = useState(false);
  const [vars, setVars] = useState<LetterVars>(() => defaultVars(job));
  const [source, setSource] = useState<"template" | "tailored">("template");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [staged, setStaged] = useState<Staged | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setVars(defaultVars(job));
    setStaged(null);
    setError("");
    setOpen(false);
    setSource("template");
  }, [job.id]);

  const applyProfile = profile.candidate.applyProfile;
  const template = profile.candidate.letterTemplate;
  const gaps = useMemo(() => (applyProfile ? profileGaps(applyProfile) : []), [applyProfile]);
  const name = profile.candidate.signatureName || profile.candidate.cv?.name || "";

  async function prepare() {
    setError("");
    setStaged(null);
    setCopied(false);
    if (!applyProfile || !template) {
      setError('Add the master profile and letter template under Settings > "Apply automation" first.');
      return;
    }
    try {
      setBusy("Building the cover letter PDF…");
      const letter = source === "tailored" && docs ? docs.cover_letter : letterFromTemplate(template, vars);
      const [{ url: baseUrl }, fonts] = await Promise.all([
        callFunction<{ url: string }>("apply-files", { action: "base-url" }),
        loadFonts(),
      ]);
      const base = await fetch(baseUrl).then((r) => r.arrayBuffer());
      const pdf = await renderLetterPdf(letter, name, base, fonts);

      setBusy("Storing the files behind private links…");
      const files = await callFunction<{ cv: string; letter: string; references: string | null; expires_at: string }>("apply-files", {
        action: "stage",
        job_id: job.id,
        pdf: toBase64(pdf.bytes),
      });
      const company = safe(vars.company) || "Company";
      const prompt = applyPrompt({
        job,
        profile: applyProfile,
        files,
        fileNames: { cv: `CV - ${safe(name)}.pdf`, letter: `Cover Letter - ${safe(name)} - ${company}.pdf`, references: `References - ${safe(name)}.pdf` },
        letter,
      });
      const letterUrl = URL.createObjectURL(new Blob([pdf.bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
      setStaged({ prompt, letterUrl, overflow: pdf.overflow });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  }

  async function copy() {
    if (!staged) return;
    await navigator.clipboard.writeText(staged.prompt);
    setCopied(true);
  }

  function markApplied() {
    if (window.confirm(`Mark "${job.title}" at ${job.company} as applied? Only do this after you pressed Submit on the portal.`)) {
      onApplied();
    }
  }

  if (!open) {
    return (
      <button className="primary" onClick={() => setOpen(true)}>
        Apply with Claude
      </button>
    );
  }

  return (
    <section className="apply-panel card">
      <h3>Apply with Claude (Edge)</h3>
      <p className="muted small">
        Claude fills the portal from her master profile, uploads her CV and this cover letter, then stops before Submit
        so you can review.
      </p>
      {gaps.length > 0 && (
        <p className="notice small">
          {gaps.length} profile fields are still TODO (Settings &gt; Apply automation). Claude asks you when a form needs one.
        </p>
      )}
      <div className="apply-vars">
        <label>
          Company
          <input value={vars.company} onChange={(e) => setVars({ ...vars, company: e.target.value })} />
        </label>
        <label>
          Role
          <input value={vars.role} onChange={(e) => setVars({ ...vars, role: e.target.value })} />
        </label>
        <label>
          Dear …,
          <input value={vars.salutation_name} onChange={(e) => setVars({ ...vars, salutation_name: e.target.value })} />
        </label>
        {docs && (
          <label>
            Letter
            <select value={source} onChange={(e) => setSource(e.target.value as "template" | "tailored")}>
              <option value="template">Her template (company and role swapped)</option>
              <option value="tailored">Tailored letter written for this job</option>
            </select>
          </label>
        )}
      </div>
      <div className="detail-actions">
        <button className="primary" onClick={prepare} disabled={!!busy}>
          {staged ? "Rebuild" : "Prepare application"}
        </button>
        {job.url && (
          <a className="button" href={job.url} target="_blank" rel="noreferrer">
            Open posting ↗
          </a>
        )}
        <button onClick={markApplied}>I submitted it: mark as applied</button>
      </div>
      {busy && <div className="notice">{busy}</div>}
      {error && <div className="notice error">{error}</div>}
      {staged && (
        <>
          {staged.overflow && (
            <div className="notice error">The letter runs past one page. Shorten it before applying.</div>
          )}
          <ol className="small apply-steps">
            <li>
              <a href={staged.letterUrl} target="_blank" rel="noreferrer">
                Check the cover letter PDF
              </a>
              .
            </li>
            <li>
              <button className="primary" onClick={copy}>
                {copied ? "Copied ✓" : "Copy message for Claude"}
              </button>{" "}
              and paste it into Claude Desktop. The file links work for 3 hours.
            </li>
            <li>Watch Edge; handle sign-ins, email codes and CAPTCHAs when Claude asks.</li>
            <li>Review the page and Claude's summary, press Submit yourself, then mark the job as applied here.</li>
          </ol>
          <details>
            <summary className="small">Show message</summary>
            <textarea className="mono" rows={10} readOnly value={staged.prompt} />
          </details>
        </>
      )}
    </section>
  );
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
