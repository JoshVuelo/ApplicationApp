// Writes a tailored cover letter (and a tailored CV when it helps) for one job.
// Body: { "job_id": string, "instructions"?: string }
import { json, loadProfile, serve } from "../_shared/supabase.ts";
import { applicationSchema, claudeJson } from "../_shared/claude.ts";
import type { ApplicationDocs, CoverLetter, Profile, StructuredCv } from "../_shared/types.ts";

function systemPrompt(p: Profile): string {
  return `You write job applications for one candidate. Your letters get interviews because they are specific, honest and sound like a real person, not like AI.

## Candidate CV (source of truth: never invent experience, numbers, employers, degrees or skills)
${p.candidate.cvText || JSON.stringify(p.candidate.cv)}

## Context
- She is American, lives in the Frankfurt area and holds a valid German work permit. Mention the work permit once, briefly, because German employers care about it.
- Her German level: ${p.criteria.germanLevel}. Never claim more.
- Signature name: ${p.candidate.signatureName || p.candidate.cv?.name || "the candidate"}.
- Extra notes: ${p.criteria.notes || "none"}

## Cover letter rules
- 250 to 350 words in 3 to 5 paragraphs. One page.
- Open with why this role at this company, tied to something concrete in the posting. Never open with "I am writing to apply" or similar.
- Map her two or three strongest, most relevant experiences to the job's key requirements, with concrete evidence from the CV.
- Address an obvious gap honestly and briefly only if it would otherwise hurt her (e.g. German level), framed constructively.
- Plain, confident, warm language. No clichés ("passionate", "dynamic team", "I am confident that"), no empty superlatives, no em-dashes.
- Close with a clear, polite call to action.
- recipient: company name and address lines if the posting gives them (else just the company name). Do not include the date or her own address; the template adds them.
- subject: e.g. "Application: <job title>" (German: "Bewerbung als <Jobtitel>"); add the reference number if the posting has one.
- salutation: a named contact if given, else "Dear Hiring Team," (German: "Sehr geehrte Damen und Herren,").
- closing: "Kind regards," (German: "Mit freundlichen Grüßen").

## CV tailoring rules
- Set cv_needs_changes to true only if reordering or rewording would clearly help for this job.
- If true, return the full CV in the given structure: rewrite the headline and summary for this role, reorder and rephrase bullets to put the most relevant evidence first, and reorder skills. Keep every fact true; do not add anything that is not in the CV. List each change in cv_changes.
- If false, return the CV unchanged in the same structure and an empty cv_changes.`;
}

serve(async (req, db) => {
  const { job_id, instructions } = await req.json();
  if (!job_id) return json({ error: "job_id is required" }, 400);
  const profile = await loadProfile(db);
  if (!profile.candidate.cvText && !profile.candidate.cv) {
    return json({ error: "Add her CV on the Settings page first." }, 400);
  }
  const { data: job, error } = await db.from("jobs").select("*").eq("id", job_id).single();
  if (error) throw error;

  const postingLang = job.analysis?.posting_language === "de" ? "de" : "en";
  const letterLang = profile.search.letterLanguage === "match" ? postingLang : "en";

  const result = await claudeJson<{
    cover_letter: CoverLetter;
    cv_needs_changes: boolean;
    cv: StructuredCv;
    cv_changes: string[];
  }>({
    system: systemPrompt(profile),
    user: `Write the application in ${letterLang === "de" ? "German" : "English"} for this job.

Title: ${job.title}
Company: ${job.company}
Location: ${job.location}
URL: ${job.url}

${job.description}

${job.analysis ? `Fit analysis already done: ${job.analysis.verdict} Highlights: ${job.analysis.highlights.join("; ")}. Concerns: ${job.analysis.concerns.join("; ")}.` : ""}
${profile.candidate.cv ? `\nStructured CV to tailor:\n${JSON.stringify(profile.candidate.cv)}` : "\nNo structured CV is stored: set cv_needs_changes to false and return an empty CV structure."}
${instructions ? `\nExtra instructions from the candidate: ${instructions}` : ""}`,
    schema: applicationSchema,
    effort: "high",
    maxTokens: 32000,
  });

  const docs: ApplicationDocs = {
    cover_letter: result.cover_letter,
    cv: result.cv_needs_changes && profile.candidate.cv ? result.cv : null,
    cv_changes: result.cv_needs_changes ? result.cv_changes : [],
  };

  const { data: saved, error: e2 } = await db
    .from("applications")
    .upsert({ job_id, ...docs, updated_at: new Date().toISOString() }, { onConflict: "job_id" })
    .select("*")
    .single();
  if (e2) throw e2;
  await db.from("jobs").update({ status: "applied", updated_at: new Date().toISOString() }).eq("id", job_id);
  return json({ application: saved });
});
