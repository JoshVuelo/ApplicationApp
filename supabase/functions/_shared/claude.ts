import Anthropic from "npm:@anthropic-ai/sdk@1.15.0";

/** Letters need the best writing; scoring and extraction run on the much cheaper Haiku. */
export const WRITING_MODEL = "claude-opus-5-5";
export const FAST_MODEL = "claude-haiku-5-5";

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    throw new Error("ANTHROPIC_API_KEY is not set. Add it under Supabase > Edge Functions > Secrets.");
  }
  client ??= new Anthropic();
  return client;
}

type Effort = "low" | "medium" | "high";

/**
 * One Claude call that must return JSON matching `schema` (structured outputs).
 * Uses server-side refusal fallbacks so a rare safety-classifier decline is retried on another model.
 */
export async function claudeJson<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: Effort;
  model?: "fast" | "writing";
  maxTokens?: number;
}): Promise<T> {
  const writing = opts.model === "writing";
  const stream = getClient().beta.messages.stream({
    model: writing ? WRITING_MODEL : FAST_MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    // Server-side refusal fallback exists for Opus; Haiku has none.
    ...(writing ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: { type: "json_schema", schema: opts.schema } },
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude declined this request.");
  if (msg.stop_reason === "max_tokens") throw new Error("Claude's answer was cut off (max_tokens).");
  const text = msg.content
    .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Claude returned invalid JSON.");
  }
}

// ---------- JSON schemas (strict: every object lists all properties as required) ----------

const str = { type: "string" };
const strArr = { type: "array", items: str };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const enm = (...values: string[]) => ({ type: "string", enum: values });
const score = { type: "integer", description: "0 (poor fit) to 10 (perfect fit); 5 when unknown" };

export const analysisSchema = obj({
  work_mode: enm("remote", "hybrid", "onsite", "unknown"),
  hours: enm("full_time", "part_time", "both", "unknown"),
  industry: str,
  main_responsibility: str,
  language_required: enm("english", "german", "both", "unknown"),
  german_level_required: enm("none", "A1", "A2", "B1", "B2", "C1", "C2", "unknown"),
  posting_language: enm("en", "de", "other"),
  seniority: str,
  salary: str,
  pay_estimate: str,
  sub_scores: obj({
    workMode: score,
    hours: score,
    industry: score,
    responsibilities: score,
    language: score,
    seniority: score,
    pay: score,
  }),
  dealbreaker: str,
  highlights: strArr,
  concerns: strArr,
  verdict: str,
});

const cvEntry = obj({
  role: str,
  organization: str,
  location: str,
  start: str,
  end: str,
  bullets: strArr,
});

export const cvSchema = obj({
  name: str,
  headline: str,
  personal: { type: "array", items: str, description: 'Sidebar facts as "Label: value"' },
  contact: obj({ email: str, phone: str, location: str, linkedin: str, website: str }),
  summary: str,
  experience: { type: "array", items: cvEntry },
  education: { type: "array", items: cvEntry },
  skills: strArr,
  languages: { type: "array", items: str, description: '"Language: level"' },
  extras: { type: "array", items: obj({ title: str, items: strArr }) },
});

export const applicationSchema = obj({
  cover_letter: obj({
    language: enm("en", "de"),
    recipient: strArr,
    subject: str,
    salutation: str,
    paragraphs: strArr,
    closing: str,
  }),
  cv_needs_changes: { type: "boolean" },
  cv: cvSchema,
  cv_changes: strArr,
});

export const importedJobSchema = obj({
  is_job_posting: { type: "boolean" },
  title: str,
  company: str,
  location: str,
  posted_at: { type: "string", description: "ISO date (YYYY-MM-DD) or empty if unknown" },
  description: { type: "string", description: "The full job description as plain text, unshortened." },
});
