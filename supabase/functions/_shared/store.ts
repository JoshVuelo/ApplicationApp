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
  return { found: rows.length, new: inserted };
}
