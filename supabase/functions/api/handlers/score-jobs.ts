// Scores pending jobs. Body: { "job_id"?: string, "limit"?: number }.
// With job_id the job is (re)scored right away; otherwise up to `limit` pending jobs are scored.
import type { Handler } from "../../_shared/supabase.ts";
import { json, loadProfile } from "../../_shared/supabase.ts";
import { analyzeJob, scorePending } from "../../_shared/score.ts";

export const handler: Handler = async (req, db) => {
  const body = await req.json().catch(() => ({}));
  const profile = await loadProfile(db);

  if (body.job_id) {
    const { data: job, error: e2 } = await db.from("jobs").select("*").eq("id", body.job_id).single();
    if (e2) throw e2;
    const analysis = await analyzeJob(profile, job);
    const { data: updated, error: e3 } = await db
      .from("jobs")
      .update({ analysis, score_status: "scored", score_error: null, scored_at: new Date().toISOString() })
      .eq("id", body.job_id)
      .select("*")
      .single();
    if (e3) throw e3;
    return json({ job: updated });
  }

  const limit = Math.min(Number(body.limit) || profile.search.maxScorePerRun, 60);
  const counts = await scorePending(db, profile, limit);
  const { count } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("score_status", "pending");
  return json({ ...counts, remaining: count ?? 0 });
};
