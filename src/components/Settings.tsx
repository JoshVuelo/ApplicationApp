import { useEffect, useState } from "react";
import { callFunction, supabase } from "../lib/supabase";
import { useProfile, type Profile } from "../lib/data";
import { CRITERIA_KEYS } from "../../supabase/functions/_shared/scoring.ts";
import type { ApplyProfile, GermanLevel, Hours, LetterTemplate, StructuredCv, WorkMode } from "../../supabase/functions/_shared/types.ts";
import { profileGaps } from "../lib/applyLetter";
import { cvHtml } from "../templates/cv";
import { printHtml } from "../lib/pdf";

const list = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
const joined = (a: string[]) => a.join(", ");

const WEIGHT_LABELS: Record<string, string> = {
  workMode: "Remote / hybrid / on-site",
  hours: "Full-time / part-time",
  industry: "Industry",
  responsibilities: "Responsibilities",
  language: "English working language",
  seniority: "Seniority",
  pay: "Pay level",
};

export function Settings() {
  const { profile, error, save } = useProfile();
  const [p, setP] = useState<Profile | null>(null);
  const [status, setStatus] = useState("");
  const [cvJson, setCvJson] = useState("");

  useEffect(() => {
    if (profile) {
      setP(profile);
      setCvJson(profile.candidate.cv ? JSON.stringify(profile.candidate.cv, null, 2) : "");
    }
  }, [profile]);

  if (error) return <div className="notice error">{error}</div>;
  if (!p) return null;

  const c = p.criteria;
  const s = p.search;
  const setCriteria = (patch: Partial<Profile["criteria"]>) => setP({ ...p, criteria: { ...c, ...patch } });
  const setSearch = (patch: Partial<Profile["search"]>) => setP({ ...p, search: { ...s, ...patch } });
  const setCandidate = (patch: Partial<Profile["candidate"]>) => setP({ ...p, candidate: { ...p.candidate, ...patch } });

  async function onSave() {
    let cv: StructuredCv | null = null;
    if (cvJson.trim()) {
      try {
        cv = JSON.parse(cvJson);
      } catch {
        setStatus("The structured CV isn't valid JSON. Fix it or clear it.");
        return;
      }
    }
    try {
      await save({ ...p!, candidate: { ...p!.candidate, cv } });
      setStatus('Saved. New weights apply immediately. To apply changed criteria to jobs already scored, click "Re-score all jobs".');
    } catch (e) {
      setStatus(String(e));
    }
  }

  async function structureCv() {
    setStatus("Claude is structuring the CV…");
    try {
      const { cv } = await callFunction<{ cv: StructuredCv }>("parse-cv", { text: p!.candidate.cvText });
      setCvJson(JSON.stringify(cv, null, 2));
      setStatus("CV structured. Check it, then click Save.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }

  async function rescoreAll() {
    const { error, count } = await supabase
      .from("jobs")
      .update({ score_status: "pending" }, { count: "exact" })
      .in("status", ["new", "saved"])
      .in("score_status", ["scored", "error"]);
    setStatus(
      error
        ? error.message
        : `${count ?? 0} jobs will be re-scored with the saved criteria over the next few hours (about 60 every 30 minutes). Old scores stay visible until then.`,
    );
  }

  const toggle = <T extends string>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="settings">
      <div className="settings-bar">
        <button className="primary" onClick={onSave}>
          Save
        </button>
        <button onClick={rescoreAll} title="Score all open jobs again with the saved criteria (about €0.002 per job)">
          Re-score all jobs
        </button>
        {status && <span className="muted">{status}</span>}
      </div>

      <section className="card">
        <h2>What matters most (weights)</h2>
        <p className="muted">0 = ignore, 5 = most important. The fit score is the weighted average of Claude's ratings.</p>
        {CRITERIA_KEYS.map((k) => (
          <label key={k} className="row">
            <span>{WEIGHT_LABELS[k]}</span>
            <input
              type="range"
              min={0}
              max={5}
              value={c.weights[k]}
              onChange={(e) => setCriteria({ weights: { ...c.weights, [k]: +e.target.value } })}
            />
            <span>{c.weights[k]}</span>
          </label>
        ))}
      </section>

      <section className="card">
        <h2>Criteria</h2>
        <div className="row">
          <span>Preferred work mode</span>
          {(["remote", "hybrid", "onsite"] as WorkMode[]).map((m) => (
            <label key={m} className="check">
              <input
                type="checkbox"
                checked={c.workModes.preferred.includes(m)}
                onChange={() => setCriteria({ workModes: { ...c.workModes, preferred: toggle(c.workModes.preferred, m) } })}
              />
              {m}
            </label>
          ))}
        </div>
        <div className="row">
          <span>Also acceptable</span>
          {(["remote", "hybrid", "onsite"] as WorkMode[]).map((m) => (
            <label key={m} className="check">
              <input
                type="checkbox"
                checked={c.workModes.acceptable.includes(m)}
                onChange={() => setCriteria({ workModes: { ...c.workModes, acceptable: toggle(c.workModes.acceptable, m) } })}
              />
              {m}
            </label>
          ))}
        </div>
        <div className="row">
          <span>Hours</span>
          {(["full_time", "part_time"] as Hours[]).map((h) => (
            <label key={h} className="check">
              <input
                type="checkbox"
                checked={c.hours.preferred.includes(h)}
                onChange={() => setCriteria({ hours: { preferred: toggle(c.hours.preferred, h) } })}
              />
              {h.replace("_", "-")}
            </label>
          ))}
        </div>
        <label>
          Her German level
          <select value={c.germanLevel} onChange={(e) => setCriteria({ germanLevel: e.target.value as GermanLevel })}>
            {["none", "A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <ListField label="Industries she wants" value={c.industries.preferred} onChange={(v) => setCriteria({ industries: { ...c.industries, preferred: v } })} />
        <ListField label="Industries to avoid" value={c.industries.avoid} onChange={(v) => setCriteria({ industries: { ...c.industries, avoid: v } })} />
        <ListField
          label="Responsibilities she wants (what she'd do day to day)"
          value={c.responsibilities.preferred}
          onChange={(v) => setCriteria({ responsibilities: { ...c.responsibilities, preferred: v } })}
        />
        <ListField
          label="Responsibilities to avoid"
          value={c.responsibilities.avoid}
          onChange={(v) => setCriteria({ responsibilities: { ...c.responsibilities, avoid: v } })}
        />
        <ListField label="Seniority (e.g. junior, mid, senior, lead)" value={c.seniority.preferred} onChange={(v) => setCriteria({ seniority: { preferred: v } })} />
        <label>
          Pay expectation
          <input value={c.pay} onChange={(e) => setCriteria({ pay: e.target.value })} />
        </label>
        <ListField label="Dealbreakers (one per line)" value={c.dealbreakers} onChange={(v) => setCriteria({ dealbreakers: v })} multiline />
        <label>
          Anything else Claude should know
          <textarea rows={3} value={c.notes} onChange={(e) => setCriteria({ notes: e.target.value })} />
        </label>
      </section>

      <section className="card">
        <h2>Search</h2>
        <ListField
          label="Search terms for job boards (job titles or fields; each is a separate search)"
          value={s.keywords}
          onChange={(v) => setSearch({ keywords: v })}
        />
        <div className="row">
          <label>
            Location
            <input value={s.location} onChange={(e) => setSearch({ location: e.target.value })} />
          </label>
          <label>
            Radius (km)
            <input type="number" value={s.radiusKm} onChange={(e) => setSearch({ radiusKm: +e.target.value })} />
          </label>
          <label>
            Posted within (days)
            <input type="number" value={s.days} onChange={(e) => setSearch({ days: +e.target.value })} />
          </label>
          <label>
            Max jobs scored per run
            <input type="number" value={s.maxScorePerRun} onChange={(e) => setSearch({ maxScorePerRun: +e.target.value })} />
          </label>
        </div>
        <ListField label="Skip titles containing" value={s.excludeTitleWords} onChange={(v) => setSearch({ excludeTitleWords: v })} />
        <ListField
          label="Only score titles containing one of these word starts (empty = score all; e.g. recruit matches Recruiter)"
          value={s.titleMustInclude ?? []}
          onChange={(v) => setSearch({ titleMustInclude: v })}
        />
        <label className="check">
          <input type="checkbox" checked={!!s.skipGermanPostings} onChange={(e) => setSearch({ skipGermanPostings: e.target.checked })} />
          Skip postings written in German (they almost always require German)
        </label>
        <ListField
          label="Company career pages on Greenhouse (board name from boards.greenhouse.io/NAME)"
          value={s.greenhouseBoards}
          onChange={(v) => setSearch({ greenhouseBoards: v })}
        />
        <ListField label="Company career pages on Lever (jobs.lever.co/NAME)" value={s.leverCompanies} onChange={(v) => setSearch({ leverCompanies: v })} />
        <ListField label="Company career pages on Personio (NAME.jobs.personio.de)" value={s.personioCompanies} onChange={(v) => setSearch({ personioCompanies: v })} />
      </section>

      <section className="card">
        <h2>Her CV</h2>
        <div className="row">
          <label>
            Name for signature
            <input value={p.candidate.signatureName} onChange={(e) => setCandidate({ signatureName: e.target.value })} />
          </label>
          <label>
            Address line on letters
            <input value={p.candidate.address} onChange={(e) => setCandidate({ address: e.target.value })} />
          </label>
        </div>
        <div className="row">
          <label>
            Photo (round, top right of CV and letter)
            <input type="file" accept="image/*" onChange={async (e) => e.target.files?.[0] && setCandidate({ photo: await toDataUrl(e.target.files[0], 320, true) })} />
          </label>
          {p.candidate.photo && <img src={p.candidate.photo} alt="" className="thumb round" />}
          <label>
            Flags under the photo (left, right)
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={async (e) => setCandidate({ flags: await Promise.all([...(e.target.files ?? [])].slice(0, 2).map((f) => toDataUrl(f, 90, false))) })}
            />
          </label>
          {(p.candidate.flags ?? []).map((f, i) => (
            <img key={i} src={f} alt="" className="thumb" />
          ))}
        </div>
        <label>
          A cover letter she wrote herself (Claude matches her voice)
          <textarea rows={6} value={p.candidate.sampleLetter ?? ""} onChange={(e) => setCandidate({ sampleLetter: e.target.value })} />
        </label>
        <label>
          CV text (paste the full CV; this is what Claude reads)
          <textarea rows={14} value={p.candidate.cvText} onChange={(e) => setCandidate({ cvText: e.target.value })} />
        </label>
        <div className="detail-actions">
          <button onClick={structureCv} disabled={p.candidate.cvText.length < 100}>
            Structure CV for the PDF template
          </button>
          {cvJson && (
            <button
              onClick={() => {
                try {
                  printHtml(cvHtml(JSON.parse(cvJson), "CV", p));
                } catch {
                  setStatus("The structured CV isn't valid JSON.");
                }
              }}
            >
              Preview CV PDF
            </button>
          )}
        </div>
        <details>
          <summary>Structured CV (advanced, editable)</summary>
          <textarea className="mono" rows={18} value={cvJson} onChange={(e) => setCvJson(e.target.value)} />
        </details>
      </section>

      <ApplySettings candidate={p.candidate} onChange={setCandidate} />
    </div>
  );
}

/** Master profile, letter template and the two PDFs the apply-job skill uploads. */
function ApplySettings({
  candidate,
  onChange,
}: {
  candidate: Profile["candidate"];
  onChange: (patch: Partial<Profile["candidate"]>) => void;
}) {
  const [files, setFiles] = useState<{ cv: string | null; letter_base: string | null; references: string | null } | null>(null);
  const [msg, setMsg] = useState("");
  const gaps = candidate.applyProfile ? profileGaps(candidate.applyProfile) : [];

  useEffect(() => {
    callFunction<{ cv: string | null; letter_base: string | null; references: string | null }>("apply-files", { action: "status" })
      .then(setFiles)
      .catch((e) => setMsg(String(e instanceof Error ? e.message : e)));
  }, []);

  async function upload(kind: "cv" | "letter_base" | "references", file: File | undefined) {
    if (!file) return;
    setMsg("Uploading…");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      await callFunction("apply-files", { action: "upload", kind, pdf: btoa(bin) });
      setFiles(await callFunction("apply-files", { action: "status" }));
      setMsg("Uploaded.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  const when = (d: string | null | undefined) => (d ? `uploaded ${new Date(d).toLocaleDateString("en-GB")}` : "missing");

  return (
    <section className="card">
      <h2>Apply automation</h2>
      <p className="muted">
        Used by "Apply with Claude": Claude fills job portals in Edge from this profile, uploads these files and stops
        before Submit. Fields starting with TODO are gaps; Claude asks you when a form needs one.
      </p>
      <div className="file-row">
        <strong>CV PDF</strong> <span className="muted">({when(files?.cv)}, uploaded unchanged)</span>
        <input type="file" accept="application/pdf" onChange={(e) => upload("cv", e.target.files?.[0])} />
      </div>
      <div className="file-row">
        <strong>Letter base PDF</strong>{" "}
        <span className="muted">({when(files?.letter_base)}, her letter design with header only, from scripts/make_letter_base.py)</span>
        <input type="file" accept="application/pdf" onChange={(e) => upload("letter_base", e.target.files?.[0])} />
      </div>
      <div className="file-row">
        <strong>References PDF</strong>{" "}
        <span className="muted">({when(files?.references)}, letter of recommendation; uploaded to every application that has room for it)</span>
        <input type="file" accept="application/pdf" onChange={(e) => upload("references", e.target.files?.[0])} />
      </div>
      {msg && <p className="muted">{msg}</p>}
      <JsonField
        label={`Master profile${gaps.length ? ` (${gaps.length} TODO gaps: ${gaps.slice(0, 6).join(", ")}${gaps.length > 6 ? ", …" : ""})` : ""}`}
        value={candidate.applyProfile}
        onChange={(v) => onChange({ applyProfile: v as ApplyProfile })}
        rows={22}
      />
      <JsonField
        label="Cover letter template ({{company}}, {{role}} and {{salutation_name}} change per job)"
        value={candidate.letterTemplate}
        onChange={(v) => onChange({ letterTemplate: v as LetterTemplate })}
        rows={14}
      />
    </section>
  );
}

function JsonField({ label, value, onChange, rows }: { label: string; value: unknown; onChange: (v: unknown) => void; rows: number }) {
  const [text, setText] = useState(() => (value ? JSON.stringify(value, null, 2) : ""));
  const [bad, setBad] = useState(false);
  return (
    <details>
      <summary>
        {label}
        {bad && <span className="error"> (invalid JSON, not saved)</span>}
      </summary>
      <textarea
        className="mono"
        rows={rows}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            onChange(JSON.parse(e.target.value));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
    </details>
  );
}

function ListField(props: { label: string; value: string[]; onChange: (v: string[]) => void; multiline?: boolean }) {
  const [text, setText] = useState(props.multiline ? props.value.join("\n") : joined(props.value));
  const update = (v: string) => {
    setText(v);
    props.onChange(list(v));
  };
  return (
    <label>
      {props.label}
      {props.multiline ? (
        <textarea rows={3} value={text} onChange={(e) => update(e.target.value)} />
      ) : (
        <input value={text} onChange={(e) => update(e.target.value)} />
      )}
    </label>
  );
}

/** Downscales an image file to a JPEG data URL (square crop for the photo). */
function toDataUrl(file: File, size: number, square: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = size / (square ? Math.min(img.width, img.height) : Math.max(img.width, img.height));
      const w = square ? size : Math.round(img.width * scale);
      const h = square ? size : Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      if (square) {
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 4, s, s, 0, 0, w, h);
      } else {
        ctx.drawImage(img, 0, 0, w, h);
      }
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
