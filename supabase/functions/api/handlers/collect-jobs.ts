// Collects jobs from all sources, stores new ones, then scores them in the background.
// Called daily by pg_cron (x-cron-secret) and by the dashboard's "Refresh" button.
import type { Handler } from "../../_shared/supabase.ts";
import { json, loadProfile } from "../../_shared/supabase.ts";
import { collectAll } from "../../_shared/sources.ts";
import { dedupeKey, titleExcluded } from "../../_shared/scoring.ts";
import { scorePending, scoringEnabled } from "../../_shared/score.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

export const handler: Handler = async (_req, db) => {
  const profile = await loadProfile(db);
  const results = await collectAll(profile.search);

  const seen = new Set<string>();
  const rows = [];
  for (const r of results) {
    for (const j of r.jobs) {
      if (!j.title || !j.source_id) continue;
      const key = dedupeKey(j.title, j.company);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        ...j,
        dedupe_key: key,
        score_status: titleExcluded(j.title, profile.search.excludeTitleWords) ? "skipped" : "pending",
      });
    }
  }

  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await db
      .from("jobs")
      .upsert(rows.slice(i, i + 500), { onConflict: "dedupe_key", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    inserted += data?.length ?? 0;
  }

  EdgeRuntime.waitUntil(
    scorePending(db, profile, profile.search.maxScorePerRun).then(
      (c) => console.log("scoring done", c),
      (e) => console.error("scoring failed", e),
    ),
  );

  return json({
    found: rows.length,
    new: inserted,
    sources: results.map((r) => ({ source: r.source, found: r.jobs.length, error: r.error ?? null })),
    scoring: scoringEnabled() ? "started in background" : "waiting for ANTHROPIC_API_KEY",
  });
};
