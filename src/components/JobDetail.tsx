import { useEffect, useState } from "react";
import { callFunction } from "../lib/supabase";
import { loadApplication, saveApplication, type ApplicationDocs, type Job, type Profile } from "../lib/data";
import { HOURS_LABEL, LANG_LABEL, WORK_MODE_LABEL, daysAgo, scoreClass } from "../lib/format";
import { letterHtml } from "../templates/letter";
import { cvHtml } from "../templates/cv";
import { printHtml } from "../lib/pdf";
import { PlatformTags } from "./PlatformTags";
import { ApplyPanel } from "./ApplyPanel";

interface Props {
  job: Job;
  profile: Profile;
  score: number | null;
  onClose: () => void;
  onStatus: (s: Job["status"]) => void;
  onUpdated: (job: Job) => void;
}

export function JobDetail({ job, profile, score, onClose, onStatus, onUpdated }: Props) {
  const [docs, setDocs] = useState<ApplicationDocs | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [instructions, setInstructions] = useState("");
  const a = job.analysis;

  useEffect(() => {
    setDocs(null);
    setError("");
    loadApplication(job.id).then(setDocs);
  }, [job.id]);

  async function apply() {
    setBusy("Claude is writing the cover letter and checking the CV. This takes up to a minute…");
    setError("");
    const before = job.status;
    try {
      const { application } = await callFunction<{ application: ApplicationDocs }>("generate-application", {
        job_id: job.id,
        instructions: instructions.trim() || undefined,
      });
      setDocs(application);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      // Older api versions mark the job applied when they write a letter, even if the request then fails here.
      // Keep the old status (and the Apply with Claude button) until she confirms she submitted.
      if (before !== "applied") onStatus(before);
    }
    setBusy("");
  }

  async function rescore() {
    setBusy("Re-scoring…");
    setError("");
    try {
      const { job: updated } = await callFunction<{ job: Job }>("score-jobs", { job_id: job.id });
      onUpdated(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  }

  const company = job.company.replace(/[^\w\s-]/g, "").trim();
  const cvForJob = docs?.cv ?? profile.candidate.cv;

  return (
    <aside className="detail">
      <div className="detail-head">
        <div className={scoreClass(score)}>{score ?? "…"}</div>
        <div>
          <h2>{job.title}</h2>
          <div className="job-meta">
            {job.company} · {job.location} · {daysAgo(job.posted_at)}
            <PlatformTags job={job} />
          </div>
        </div>
        <button className="icon" onClick={onClose} title="Close">
          ✕
        </button>
      </div>

      <div className="detail-actions">
        {job.url && (
          <a className="button" href={job.url} target="_blank" rel="noreferrer">
            Open posting ↗
          </a>
        )}
        {job.status !== "saved" && job.status !== "applied" && <button onClick={() => onStatus("saved")}>Save for later</button>}
        {job.status !== "discarded" ? (
          <button onClick={() => onStatus("discarded")}>Discard</button>
        ) : (
          <button onClick={() => onStatus("new")}>Restore</button>
        )}
        <button onClick={apply} disabled={!!busy} title="Claude writes a new letter for this job in her voice">
          {docs ? "Rewrite tailored letter" : "Write tailored letter"}
        </button>
        {job.status === "applied" ? (
          <>
            <span className="tag">Applied</span>
            <button onClick={() => onStatus("saved")} title="Move back to Saved and show Apply with Claude again">
              Undo applied
            </button>
          </>
        ) : (
          <ApplyPanel job={job} profile={profile} docs={docs} onApplied={() => onStatus("applied")} />
        )}
      </div>
      <input
        className="instructions"
        placeholder="Optional note for the letter, e.g. 'mention my volunteer work at …'"
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
      />

      {busy && <div className="notice">{busy}</div>}
      {error && <div className="notice error">{error}</div>}

      {docs && (
        <section className="docs">
          <h3>Application</h3>
          <div className="detail-actions">
            <button className="primary" onClick={() => printHtml(letterHtml(docs.cover_letter, profile, `Cover Letter - ${company}`))}>
              Download cover letter PDF
            </button>
            {cvForJob && (
              <button onClick={() => printHtml(cvHtml(cvForJob, `CV - ${cvForJob.name} - ${company}`, profile))}>
                Download {docs.cv ? "tailored " : ""}CV PDF
              </button>
            )}
          </div>
          <p className="muted small">In the print window choose "Save as PDF".</p>
          {docs.cv_changes.length > 0 && (
            <details>
              <summary>CV changes for this job ({docs.cv_changes.length})</summary>
              <ul>
                {docs.cv_changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </details>
          )}
          <LetterEditor
            docs={docs}
            onChange={async (next) => {
              setDocs(next);
              await saveApplication(job.id, next).catch((e) => setError(String(e)));
            }}
          />
        </section>
      )}

      {a ? (
        <section className="analysis">
          <p className="verdict">{a.verdict}</p>
          <dl>
            <dt>Main responsibility</dt>
            <dd>{a.main_responsibility}</dd>
            <dt>Work mode</dt>
            <dd>{WORK_MODE_LABEL[a.work_mode]}</dd>
            <dt>Hours</dt>
            <dd>{HOURS_LABEL[a.hours]}</dd>
            <dt>Language</dt>
            <dd>
              {LANG_LABEL[a.language_required]}
              {a.german_level_required !== "unknown" && a.german_level_required !== "none" && ` (German ${a.german_level_required})`}
            </dd>
            <dt>Industry</dt>
            <dd>{a.industry || "?"}</dd>
            <dt>Seniority</dt>
            <dd>{a.seniority || "?"}</dd>
            <dt>Pay</dt>
            <dd>{a.salary || a.pay_estimate || "?"}</dd>
            {a.dealbreaker && (
              <>
                <dt>Dealbreaker</dt>
                <dd className="error">{a.dealbreaker}</dd>
              </>
            )}
          </dl>
          <div className="proscons">
            <ul className="pros">
              {a.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
            <ul className="cons">
              {a.concerns.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
          <SubScores analysis={a} profile={profile} />
          <button className="link" onClick={rescore} disabled={!!busy}>
            Re-score this job
          </button>
        </section>
      ) : (
        <section className="analysis">
          <p className="muted">
            {job.score_status === "error"
              ? `Scoring failed: ${job.score_error}`
              : job.score_status === "skipped"
                ? `Skipped before scoring: ${job.score_error || "filtered by the search settings"}.`
                : "Not scored yet."}{" "}
            <button className="link" onClick={rescore} disabled={!!busy}>
              Score now
            </button>
          </p>
        </section>
      )}

      <section className="description">
        <h3>Job description</h3>
        <pre>{job.description || "No description from this source. Open the posting to read it."}</pre>
      </section>
    </aside>
  );
}

function SubScores({ analysis, profile }: { analysis: NonNullable<Job["analysis"]>; profile: Profile }) {
  const labels: Record<string, string> = {
    workMode: "Work mode",
    hours: "Hours",
    industry: "Industry",
    responsibilities: "Responsibilities",
    language: "Language",
    seniority: "Seniority",
    pay: "Pay",
  };
  return (
    <div className="subscores">
      {Object.entries(labels).map(([k, label]) => {
        const v = analysis.sub_scores[k as keyof typeof analysis.sub_scores];
        const w = profile.criteria.weights[k as keyof typeof profile.criteria.weights];
        return (
          <div key={k} className="subscore" title={`weight ${w}`}>
            <span>{label}</span>
            <span className="bar">
              <span style={{ width: `${v * 10}%` }} />
            </span>
            <span>{v}/10</span>
          </div>
        );
      })}
    </div>
  );
}

function LetterEditor({ docs, onChange }: { docs: ApplicationDocs; onChange: (d: ApplicationDocs) => void }) {
  const [draft, setDraft] = useState(docs.cover_letter);
  useEffect(() => setDraft(docs.cover_letter), [docs.cover_letter]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(docs.cover_letter);
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch });

  return (
    <div className="letter-editor">
      <input value={draft.subject} onChange={(e) => set({ subject: e.target.value })} />
      <input value={draft.salutation} onChange={(e) => set({ salutation: e.target.value })} />
      {draft.paragraphs.map((p, i) => (
        <textarea
          key={i}
          rows={Math.max(3, Math.ceil(p.length / 80))}
          value={p}
          onChange={(e) => set({ paragraphs: draft.paragraphs.map((q, j) => (j === i ? e.target.value : q)) })}
        />
      ))}
      <input value={draft.closing} onChange={(e) => set({ closing: e.target.value })} />
      {dirty && (
        <button className="primary" onClick={() => onChange({ ...docs, cover_letter: draft })}>
          Save edits
        </button>
      )}
    </div>
  );
}
