// Stores collected jobs (deduplicated) and starts scoring in the background.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { RawJob } from "./sources.ts";
import type { Profile } from "./types.ts";
import { dedupeKey, titleExcluded } from "./scoring.ts";
import { scorePending } from "./score.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

export async function storeJobs(db: SupabaseClient, profile: Profile, jobs: RawJob[]): Promise<{ found: number; new: number }> {
  const seen = new Set<string>();
  const rows = [];
  for (const j of jobs) {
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

  // A job can come back with a changed title or company (new dedupe_key) but the same
  // platform id; the (source, source_id) unique key would then fail the whole batch.
  const known = new Set<string>();
  const bySource = new Map<string, string[]>();
  for (const r of rows) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r.source_id]);
  for (const [source, ids] of bySource) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from("jobs").select("source_id").eq("source", source).in("source_id", ids.slice(i, i + 200));
      if (error) throw error;
      for (const d of data ?? []) known.add(`${source}|${d.source_id}`);
    }
  }
  const fresh = rows.filter((r) => !known.has(`${r.source}|${r.source_id}`));

  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 500) {
    const { data, error } = await db
      .from("jobs")
      .upsert(fresh.slice(i, i + 500), { onConflict: "dedupe_key", ignoreDuplicates: true })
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
  return { found: rows.length, new: inserted };
}
