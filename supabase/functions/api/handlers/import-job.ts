// Manual import for sources that can't be collected automatically (LinkedIn, Xing, Facebook groups...).
// Body: { "url"?: string, "text"?: string }. Pasted text is best; a URL alone works for public pages.
import type { Handler } from "../../_shared/supabase.ts";
import { json, loadProfile } from "../../_shared/supabase.ts";
import { claudeJson, importedJobSchema } from "../../_shared/claude.ts";
import { htmlToText } from "../../_shared/sources.ts";
import { dedupeKey } from "../../_shared/scoring.ts";
import { analyzeJob } from "../../_shared/score.ts";

const BLOCKED = /linkedin\.com|xing\.com|facebook\.com|indeed\.|stepstone\./i;

export const handler: Handler = async (req, db) => {
  const { url = "", text = "" } = await req.json();
  let content = String(text).trim();
  if (!content && url) {
    if (BLOCKED.test(url)) {
      return json({ error: "This site blocks automatic reading. Open the job, copy the full text and paste it in." }, 400);
    }
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 job-search-dashboard" } });
    if (!res.ok) return json({ error: `Could not open the link (${res.status}). Paste the job text instead.` }, 400);
    content = htmlToText((await res.text()).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ""));
  }
  if (content.length < 80) return json({ error: "Paste the job text (or a public link)." }, 400);

  const extracted = await claudeJson<{
    is_job_posting: boolean;
    title: string;
    company: string;
    location: string;
    posted_at: string;
    description: string;
  }>({
    system: "Extract the job posting from the text. Keep the description complete and verbatim apart from removing navigation, cookie banners and unrelated page text.",
    user: `${url ? `Source URL: ${url}\n\n` : ""}${content.slice(0, 60000)}`,
    schema: importedJobSchema,
    effort: "low",
  });
  if (!extracted.is_job_posting) return json({ error: "That doesn't look like a job posting." }, 400);

  const profile = await loadProfile(db);
  const source = url ? new URL(url).hostname.replace(/^www\./, "") : "manual";
  const row = {
    source: `manual:${source}`,
    source_id: url || crypto.randomUUID(),
    url: url || "",
    title: extracted.title,
    company: extracted.company,
    location: extracted.location,
    description: extracted.description,
    posted_at: extracted.posted_at || new Date().toISOString(),
    dedupe_key: dedupeKey(extracted.title, extracted.company),
  };
  const { data: job, error } = await db
    .from("jobs")
    .upsert(row, { onConflict: "dedupe_key" })
    .select("*")
    .single();
  if (error) throw error;

  const analysis = await analyzeJob(profile, job);
  const { data: scored, error: e2 } = await db
    .from("jobs")
    .update({ analysis, score_status: "scored", score_error: null, scored_at: new Date().toISOString(), status: "new" })
    .eq("id", job.id)
    .select("*")
    .single();
  if (e2) throw e2;
  return json({ job: scored });
};
