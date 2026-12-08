import { useMemo, useState } from "react";
import { callFunction } from "../lib/supabase";
import { useJobs, useProfile, type Job } from "../lib/data";
import { fitScore } from "../../supabase/functions/_shared/scoring.ts";
import { HOURS_LABEL, LANG_LABEL, WORK_MODE_LABEL, daysAgo, jobSources, platformOf, scoreClass, sourceLabel } from "../lib/format";
import { JobDetail } from "./JobDetail";
import { PlatformTags } from "./PlatformTags";
import { ImportJob } from "./ImportJob";

type StatusTab = "new" | "saved" | "applied" | "discarded" | "skipped";
type Sort = "score" | "date";

interface CollectResult {
  found: number;
  new: number;
  sources: { source: string; found: number; error: string | null }[];
}

export function Dashboard() {
  const { profile } = useProfile();
  const { jobs, loading, error, reload, setStatus, upsertLocal } = useJobs();
  const [tab, setTab] = useState<StatusTab>("new");
  const [sort, setSort] = useState<Sort>("score");
  const [minScore, setMinScore] = useState(0);
  const [workMode, setWorkMode] = useState("any");
  const [hours, setHours] = useState("any");
  const [platform, setPlatform] = useState("any");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [showImport, setShowImport] = useState(false);

  const weights = profile?.criteria.weights;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs
      .map((job) => ({ job, score: weights ? fitScore(job.analysis, weights) : null }))
      .filter(({ job, score }) => {
        if (tabOf(job) !== tab) return false;
        if (minScore > 0 && (score ?? 0) < minScore) return false;
        if (workMode !== "any" && job.analysis?.work_mode !== workMode) return false;
        if (hours !== "any" && job.analysis?.hours !== hours && job.analysis?.hours !== "both") return false;
        if (platform !== "any" && !jobSources(job).some((s) => platformOf(s) === platform)) return false;
        if (q && !`${job.title} ${job.company} ${job.location} ${job.analysis?.industry ?? ""}`.toLowerCase().includes(q))
          return false;
        return true;
      })
      .sort((a, b) =>
        sort === "score"
          ? (b.score ?? -1) - (a.score ?? -1)
          : Date.parse(b.job.posted_at ?? b.job.created_at) - Date.parse(a.job.posted_at ?? a.job.created_at),
      );
  }, [jobs, weights, tab, minScore, workMode, hours, platform, query, sort]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { new: 0, saved: 0, applied: 0, discarded: 0, skipped: 0 };
    for (const j of jobs) c[tabOf(j)]++;
    return c;
  }, [jobs]);
  const platforms = useMemo(
    () => [...new Set(jobs.flatMap((j) => jobSources(j).map(platformOf)))].sort(),
    [jobs],
  );
  const pending = jobs.filter((j) => j.score_status === "pending").length;
  const selected = jobs.find((j) => j.id === selectedId) ?? null;

  async function collect() {
    setBusy("Collecting jobs from all sources…");
    setNotice("");
    try {
      const r = await callFunction<CollectResult>("collect-jobs");
      const failed = r.sources.filter((s) => s.error).map((s) => sourceLabel(s.source));
      setNotice(
        `${r.new} new jobs (${r.found} found). Scoring runs in the background, refresh in a minute.` +
          (failed.length ? ` Sources with errors: ${failed.join(", ")}.` : ""),
      );
      await reload();
    } catch (e) {
      setNotice(String(e instanceof Error ? e.message : e));
    }
    setBusy("");
  }

  async function scoreNow() {
    setBusy("Scoring jobs with Claude…");
    try {
      const r = await callFunction<{ scored: number; failed: number; remaining: number }>("score-jobs", { limit: 15 });
      setNotice(`Scored ${r.scored}${r.failed ? `, ${r.failed} failed` : ""}. ${r.remaining} still waiting.`);
      await reload();
    } catch (e) {
      setNotice(String(e instanceof Error ? e.message : e));
    }
    setBusy("");
  }

  return (
    <div className="dashboard">
      <section className="toolbar">
        <div className="status-tabs">
          {(["new", "saved", "applied", "discarded", "skipped"] as StatusTab[]).map((t) => (
            <button
              key={t}
              className={tab === t ? "tab active" : "tab"}
              onClick={() => setTab(t)}
              title={t === "skipped" ? "Filtered out before scoring (German posting, title not matching her roles, excluded word). Open one to score it anyway." : undefined}
            >
              {t[0].toUpperCase() + t.slice(1)} <span className="count">{counts[t]}</span>
            </button>
          ))}
        </div>
        <div className="actions">
          <button onClick={() => setShowImport(true)}>+ Add job from link or text</button>
          {pending > 0 && (
            <button onClick={scoreNow} disabled={!!busy}>
              Score {pending} waiting
            </button>
          )}
          <button className="primary" onClick={collect} disabled={!!busy}>
            Find new jobs
          </button>
        </div>
      </section>

      <section className="filters">
        <input placeholder="Search title, company, industry…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          Min fit {minScore}
          <input type="range" min={0} max={90} step={5} value={minScore} onChange={(e) => setMinScore(+e.target.value)} />
        </label>
        <select value={workMode} onChange={(e) => setWorkMode(e.target.value)}>
          <option value="any">Any work mode</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
        <select value={hours} onChange={(e) => setHours(e.target.value)}>
          <option value="any">Any hours</option>
          <option value="full_time">Full-time</option>
          <option value="part_time">Part-time</option>
        </select>
        <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="any">Any platform</option>
          {platforms.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="score">Best fit first</option>
          <option value="date">Newest first</option>
        </select>
      </section>

      {(busy || notice || error) && <div className={error ? "notice error" : "notice"}>{busy || notice || error}</div>}

      <div className={selected ? "split open" : "split"}>
        <ul className="job-list">
          {loading && <li className="empty">Loading…</li>}
          {!loading && rows.length === 0 && (
            <li className="empty">
              {jobs.length === 0 ? 'No jobs yet. Click "Find new jobs".' : "No jobs match these filters."}
            </li>
          )}
          {rows.map(({ job, score }) => (
            <JobRow
              key={job.id}
              job={job}
              score={score}
              active={job.id === selectedId}
              onOpen={() => setSelectedId(job.id)}
              onDiscard={() => setStatus(job.id, "discarded")}
            />
          ))}
        </ul>
        {selected && profile && (
          <JobDetail
            job={selected}
            profile={profile}
            score={fitScore(selected.analysis, profile.criteria.weights)}
            onClose={() => setSelectedId(null)}
            onStatus={(s) => setStatus(selected.id, s)}
            onUpdated={upsertLocal}
          />
        )}
      </div>

      {showImport && (
        <ImportJob
          onClose={() => setShowImport(false)}
          onImported={(job) => {
            upsertLocal(job);
            setTab("new");
            setSelectedId(job.id);
            setShowImport(false);
          }}
        />
      )}
    </div>
  );
}

/** Skipped jobs (filtered before scoring) get their own tab while still untouched. */
function tabOf(job: Job): StatusTab {
  return job.status === "new" && job.score_status === "skipped" ? "skipped" : job.status;
}

function JobRow(props: { job: Job; score: number | null; active: boolean; onOpen: () => void; onDiscard: () => void }) {
  const { job, score } = props;
  const a = job.analysis;
  return (
    <li className={props.active ? "job-row active" : "job-row"} onClick={props.onOpen}>
      <div className={scoreClass(score)} title="Fit score">
        {score ?? (job.score_status === "error" ? "!" : job.score_status === "skipped" ? "–" : "…")}
      </div>
      <div className="job-main">
        <div className="job-title">{job.title}</div>
        <div className="job-meta">
          {job.company} · {job.location} · {daysAgo(job.posted_at)}
          <PlatformTags job={job} />
        </div>
        {a && (
          <>
            <div className="chips">
              <span className="chip">{WORK_MODE_LABEL[a.work_mode]}</span>
              <span className="chip">{HOURS_LABEL[a.hours]}</span>
              <span className={a.language_required === "german" ? "chip warn" : "chip"}>{LANG_LABEL[a.language_required]}</span>
              {a.industry && <span className="chip">{a.industry}</span>}
              {a.dealbreaker && <span className="chip bad">⚠ {a.dealbreaker}</span>}
            </div>
            <div className="responsibility">{a.main_responsibility}</div>
          </>
        )}
        {a && (
          <div className="hovercard" role="tooltip">
            <strong>{a.verdict}</strong>
            {a.highlights.length > 0 && (
              <ul className="pros">
                {a.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            )}
            {a.concerns.length > 0 && (
              <ul className="cons">
                {a.concerns.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {job.status === "new" && (
        <button
          className="icon"
          title="Discard"
          onClick={(e) => {
            e.stopPropagation();
            props.onDiscard();
          }}
        >
          ✕
        </button>
      )}
    </li>
  );
}
