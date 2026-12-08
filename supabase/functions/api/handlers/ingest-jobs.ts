// Receives jobs collected outside Supabase (the daily GitHub Action: Indeed via JobSpy, LinkedIn via Apify).
// GET returns the search settings so the collector uses the same terms as the dashboard.
import type { Handler } from "../../_shared/supabase.ts";
import { json, loadProfile } from "../../_shared/supabase.ts";
import { isFrankfurtArea, type RawJob } from "../../_shared/sources.ts";
import { storeJobs } from "../../_shared/store.ts";

const ALLOWED_SOURCES = /^(indeed|linkedin|google|bundesagentur|careersite|englishjobs|europelanguagejobs|usajobs|jobspy:[a-z]+)$/;

export const handler: Handler = async (req, db) => {
  const profile = await loadProfile(db);
  if (req.method === "GET") return json({ search: profile.search });

  const body = await req.json().catch(() => ({}));
  // { known: { source, ids } } returns the ids already stored, so collectors only fetch details for new jobs.
  if (body.known?.source && Array.isArray(body.known.ids)) {
    const ids: string[] = body.known.ids.slice(0, 2000).map(String);
    const found: string[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from("jobs").select("source_id").eq("source", String(body.known.source)).in("source_id", ids.slice(i, i + 200));
      if (error) throw error;
      found.push(...(data ?? []).map((d) => d.source_id));
    }
    return json({ known: found });
  }
  const incoming: RawJob[] = Array.isArray(body.jobs) ? body.jobs.slice(0, 2000) : [];
  const jobs = incoming
    .filter((j) => ALLOWED_SOURCES.test(String(j.source)) && isFrankfurtArea(String(j.location ?? "")))
    .map((j) => ({
      source: String(j.source),
      source_id: String(j.source_id),
      url: String(j.url ?? ""),
      title: String(j.title ?? "").slice(0, 300),
      company: String(j.company ?? "").slice(0, 200),
      location: String(j.location ?? "").slice(0, 200),
      description: String(j.description ?? "").slice(0, 20000),
      posted_at: j.posted_at ? String(j.posted_at) : null,
    }));
  const stored = await storeJobs(db, profile, jobs);
  return json({ received: incoming.length, inArea: jobs.length, ...stored });
};
