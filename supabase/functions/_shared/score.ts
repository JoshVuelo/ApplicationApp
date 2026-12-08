import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { analysisSchema, claudeJson } from "./claude.ts";
import { baDescription } from "./sources.ts";
import { prefilterReason } from "./scoring.ts";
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
- hours: match on full-time/part-time. If the posting does not state hours, assume full-time (the German default) and score accordingly.
- industry: match with the industries she wants. 0-2 if it is an industry she avoids. A generic tech/SaaS/software company counts as a preferred industry only if the role itself is in one of her preferred areas (e.g. recruiting, payroll, finance operations).
- responsibilities: how well the day-to-day work matches what she wants AND what her CV shows she can do today. Be strict:
  - 0-2 if the core work is something she wants to avoid, or needs skills or experience her CV does not show (e.g. software engineering, architecture, data science, product management, enterprise sales quotas, specialist medical/legal/scientific work).
  - 6-7 if the main work is one of the responsibilities she wants and builds on skills her CV shows (transferable), so she could do it well after a short ramp-up. Examples from mortgage servicing: KYC/AML checks, client onboarding, loan or credit operations, B2B client service, payroll administration, recruiting coordination, case and escalation handling.
  - 8-10 if the main work is one of the responsibilities she wants and her CV shows that same work directly.
- language: 10 if English is the working language; low if German above her level is required.
- seniority: match between the role's level and her target level, judged from the title AND the required years of experience. Be strict:
  - 0-1 for director, head of, VP, chief, principal, staff, or any role managing managers.
  - 1-3 for senior/lead roles or roles requiring clearly more years than her CV shows in that field.
  - 8-10 when the level matches her target.
- pay: how the role's pay compares with the Frankfurt market for someone with her qualifications and experience. Use the stated salary if given; otherwise estimate from role, seniority, company type and industry. 10 = clearly above average, 6 = about average, low = below average.
Responsibilities and seniority are the most important judgements: a remote, English-speaking, well-paid job she can't do or is the wrong level for is a poor fit, and the final score is cut when either is below 5.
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
    const skip = prefilterReason(job, p.search);
    if (skip) {
      await db.from("jobs").update({ score_status: "skipped", score_error: skip, updated_at: new Date().toISOString() }).eq("id", job.id);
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
