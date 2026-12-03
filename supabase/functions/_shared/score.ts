import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { analysisSchema, claudeJson } from "./claude.ts";
import { baDescription } from "./sources.ts";
import { titleExcluded } from "./scoring.ts";
import type { JobAnalysis, Profile } from "./types.ts";

const MAX_DESCRIPTION_CHARS = 20000;

function scoringSystemPrompt(p: Profile): string {
  const c = p.criteria;
  return `You assess job postings for one specific candidate who is job hunting in the Frankfurt am Main area, Germany.
Be realistic and specific: the goal is to rank which jobs are worth her time, so do not inflate scores.

## Candidate CV
${p.candidate.cvText || "(CV not provided yet: judge fit on the criteria only)"}

## Her criteria
- Work mode: prefers ${c.workModes.preferred.join(", ") || "any"}; acceptable: ${c.workModes.acceptable.join(", ") || "none"}.
- Hours: prefers ${c.hours.preferred.join(", ") || "any"}.
- Industries she wants: ${c.industries.preferred.join(", ") || "open"}. Avoid: ${c.industries.avoid.join(", ") || "none"}.
- Responsibilities she wants: ${c.responsibilities.preferred.join(", ") || "open"}. Avoid: ${c.responsibilities.avoid.join(", ") || "none"}.
- Her German level: ${c.germanLevel}. She is a native English speaker.
- Seniority she targets: ${c.seniority.preferred.join(", ") || "open"}.
- Pay: ${c.pay || "no preference given"}.
- Dealbreakers: ${c.dealbreakers.join("; ") || "none"}.
- Other notes: ${c.notes || "none"}

## How to score
Give each sub-score from 0 (poor fit) to 10 (perfect fit). When the posting does not say, use 5.
- workMode: match between the job's remote/hybrid/onsite setup and her preferences.
- hours: match on full-time/part-time.
- industry: match with the industries she wants or avoids.
- responsibilities: how well the day-to-day work matches what she wants AND what her CV shows she can do.
- language: 10 if English is the working language; low if German above her level is required.
- seniority: match between the role's level and her target level and experience.
- pay: how the role's pay compares with the Frankfurt market for someone with her qualifications and experience. Use the stated salary if given; otherwise estimate from role, seniority, company type and industry. 10 = clearly above average, 6 = about average, low = below average.
Set "dealbreaker" to a short reason only if a dealbreaker clearly applies; otherwise an empty string.
"main_responsibility": one or two plain sentences on what she would concretely do all day.
"verdict": one sentence on whether she should apply and why.
"highlights"/"concerns": up to 3 short points each.
"salary": as stated, or empty string.
"pay_estimate": a short estimate like "about average (~€55–65k)" with the basis, e.g. "stated" or "estimated".`;
}

/** Without an API key, jobs stay pending until one is added. */
export function scoringEnabled(): boolean {
  return Boolean(Deno.env.get("ANTHROPIC_API_KEY"));
}

export async function analyzeJob(
  p: Profile,
  job: { title: string; company: string; location: string; description: string; url: string },
): Promise<JobAnalysis> {
  return claudeJson<JobAnalysis>({
    system: scoringSystemPrompt(p),
    user: `Job posting\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\nURL: ${job.url}\n\n${
      job.description.slice(0, MAX_DESCRIPTION_CHARS) || "(no description available; judge from title and company only)"
    }`,
    schema: analysisSchema,
    effort: "low",
    maxTokens: 8000,
  });
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/** Scores up to `limit` pending jobs, newest first. Returns counts. */
export async function scorePending(db: SupabaseClient, p: Profile, limit: number) {
  if (!scoringEnabled()) return { scored: 0, skipped: 0, failed: 0, note: "ANTHROPIC_API_KEY not set" };
  const { data: pending, error } = await db
    .from("jobs")
    .select("id, source, source_id, title, company, location, description, url")
    .eq("score_status", "pending")
    .order("posted_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw error;

  const counts = { scored: 0, skipped: 0, failed: 0 };
  await pool(pending ?? [], 5, async (job) => {
    if (titleExcluded(job.title, p.search.excludeTitleWords)) {
      await db.from("jobs").update({ score_status: "skipped", updated_at: new Date().toISOString() }).eq("id", job.id);
      counts.skipped++;
      return;
    }
    try {
      if (!job.description && job.source === "bundesagentur") {
        job.description = await baDescription(job.source_id);
        if (job.description) await db.from("jobs").update({ description: job.description }).eq("id", job.id);
      }
      const analysis = await analyzeJob(p, job);
      await db
        .from("jobs")
        .update({
          analysis,
          score_status: "scored",
          score_error: null,
          scored_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id);
      counts.scored++;
    } catch (e) {
      await db
        .from("jobs")
        .update({ score_status: "error", score_error: String(e).slice(0, 500), updated_at: new Date().toISOString() })
        .eq("id", job.id);
      counts.failed++;
    }
  });
  return counts;
}
