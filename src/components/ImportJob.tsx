import { useState } from "react";
import { callFunction } from "../lib/supabase";
import type { Job } from "../lib/data";

export function ImportJob(props: { onClose: () => void; onImported: (job: Job) => void }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const { job } = await callFunction<{ job: Job }>("import-job", { url: url.trim(), text: text.trim() });
      props.onImported(job);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Add a job</h2>
        <p className="muted">
          For LinkedIn, Xing, Indeed, StepStone or a Facebook group post: open the job, select all of its text, copy, and
          paste it below. Add the link too so you can get back to it. For company career pages a link alone usually works.
        </p>
        <label>
          Link
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </label>
        <label>
          Job text
          <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the full job posting" />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="modal-actions">
          <button onClick={props.onClose}>Cancel</button>
          <button className="primary" onClick={submit} disabled={busy || (!url.trim() && !text.trim())}>
            {busy ? "Reading and scoring…" : "Add and score"}
          </button>
        </div>
      </div>
    </div>
  );
}
