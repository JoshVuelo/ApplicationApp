// Collects jobs from all API sources, stores new ones, then scores them in the background.
// Called daily by pg_cron (x-cron-secret) and by the dashboard's "Find new jobs" button.
import type { Handler } from "../../_shared/supabase.ts";
import { json, loadProfile } from "../../_shared/supabase.ts";
import { collectAll } from "../../_shared/sources.ts";
import { storeJobs } from "../../_shared/store.ts";
import { scoringEnabled } from "../../_shared/score.ts";

export const handler: Handler = async (_req, db) => {
  const profile = await loadProfile(db);
  const results = await collectAll(profile.search);
  const stored = await storeJobs(db, profile, results.flatMap((r) => r.jobs));
  return json({
    ...stored,
    sources: results.map((r) => ({ source: r.source, found: r.jobs.length, error: r.error ?? null })),
    scoring: scoringEnabled() ? "started in background" : "waiting for ANTHROPIC_API_KEY",
  });
};
