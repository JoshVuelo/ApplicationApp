import { useEffect, useState } from "react";
import { callFunction } from "../lib/supabase";
import { useProfile, type Profile } from "../lib/data";
import { CRITERIA_KEYS } from "../../supabase/functions/_shared/scoring.ts";
import type { GermanLevel, Hours, StructuredCv, WorkMode } from "../../supabase/functions/_shared/types.ts";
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
      setStatus("Saved. New weights apply immediately; changed criteria apply to newly scored jobs.");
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

  const toggle = <T extends string>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="settings">
      <div className="settings-bar">
        <button className="primary" onClick={onSave}>
          Save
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
          label="Company career pages on Greenhouse (board name from boards.greenhouse.io/NAME)"
          value={s.greenhouseBoards}
          onChange={(v) => setSearch({ greenhouseBoards: v })}
        />
        <ListField label="Company career pages on Lever (jobs.lever.co/NAME)" value={s.leverCompanies} onChange={(v) => setSearch({ leverCompanies: v })} />
        <ListField label="Company career pages on Personio (NAME.jobs.personio.de)" value={s.personioCompanies} onChange={(v) => setSearch({ personioCompanies: v })} />
        <label>
          Cover letter language
          <select value={s.letterLanguage} onChange={(e) => setSearch({ letterLanguage: e.target.value as "en" | "match" })}>
            <option value="en">Always English</option>
            <option value="match">Same language as the job posting</option>
          </select>
        </label>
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
                  printHtml(cvHtml(JSON.parse(cvJson)));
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
    </div>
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
