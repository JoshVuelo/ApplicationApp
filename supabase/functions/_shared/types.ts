// Shared between the Supabase Edge Functions (Deno) and the dashboard (Vite).
// Keep this file free of runtime imports.

export type WorkMode = "remote" | "hybrid" | "onsite" | "unknown";
export type Hours = "full_time" | "part_time" | "both" | "unknown";
export type GermanLevel = "none" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export interface CriterionWeights {
  workMode: number;
  hours: number;
  industry: number;
  responsibilities: number;
  language: number;
  seniority: number;
  pay: number;
}

export interface Criteria {
  workModes: { preferred: WorkMode[]; acceptable: WorkMode[] };
  hours: { preferred: Hours[] };
  industries: { preferred: string[]; avoid: string[] };
  responsibilities: { preferred: string[]; avoid: string[] };
  /** Her German level. Jobs requiring more than this score low on language. */
  germanLevel: GermanLevel;
  seniority: { preferred: string[] };
  /** What counts as acceptable pay, e.g. "average or above for her experience". */
  pay: string;
  /** Free-text dealbreakers, e.g. "fluent German required", "commission-only". */
  dealbreakers: string[];
  /** Anything else Claude should know when judging fit. */
  notes: string;
  weights: CriterionWeights;
}

export interface SearchSettings {
  /** Search terms sent to job APIs, e.g. "Marketing Manager", "Project Manager". */
  keywords: string[];
  location: string;
  radiusKm: number;
  days: number;
  /** Titles containing any of these words are skipped before scoring (saves API cost). */
  excludeTitleWords: string[];
  /** Company career boards to watch. Greenhouse/Lever board tokens, Personio subdomains. */
  greenhouseBoards: string[];
  leverCompanies: string[];
  personioCompanies: string[];
  /** Max jobs scored per run, to cap cost. */
  maxScorePerRun: number;
}

export interface CvEntry {
  role: string;
  organization: string;
  location?: string;
  start?: string;
  end?: string;
  bullets: string[];
}

export interface StructuredCv {
  name: string;
  headline: string;
  /** Sidebar facts as "Label: value", e.g. "Date of Birth: 04.11.1995". */
  personal: string[];
  contact: { email?: string; phone?: string; location?: string; linkedin?: string; website?: string };
  summary: string;
  experience: CvEntry[];
  education: CvEntry[];
  skills: string[];
  /** "Language: level", e.g. "Spanish: Native Language". */
  languages: string[];
  /** Further sidebar sections (Essential info, Certificates, Awards...). Items may be "Label: value". */
  extras: { title: string; items: string[] }[];
}

export interface Profile {
  candidate: {
    cvText: string;
    cv: StructuredCv | null;
    signatureName: string;
    address: string;
    /** A letter she wrote herself; used as a voice/style reference, never copied. */
    sampleLetter?: string;
    /** Data URLs for the header photo and the small flags under it. */
    photo?: string;
    flags?: string[];
  };
  criteria: Criteria;
  search: SearchSettings;
}

export interface JobAnalysis {
  work_mode: WorkMode;
  hours: Hours;
  industry: string;
  main_responsibility: string;
  language_required: "english" | "german" | "both" | "unknown";
  german_level_required: GermanLevel | "unknown";
  posting_language: "en" | "de" | "other";
  seniority: string;
  salary: string;
  /** Claude's estimate of the role's pay level vs. the Frankfurt market for her profile. */
  pay_estimate: string;
  sub_scores: CriterionWeights; // each 0-10
  dealbreaker: string; // empty when none
  highlights: string[];
  concerns: string[];
  verdict: string;
}

export type JobStatus = "new" | "saved" | "discarded" | "applied";

export interface Job {
  id: string;
  source: string;
  /** Every platform the job was found on (merged duplicates). */
  sources?: string[];
  source_id: string;
  url: string;
  title: string;
  company: string;
  location: string;
  description: string;
  posted_at: string | null;
  status: JobStatus;
  score_status: "pending" | "scored" | "error" | "skipped";
  analysis: JobAnalysis | null;
  score_error: string | null;
  created_at: string;
}

export interface CoverLetter {
  language: "en" | "de";
  recipient: string[]; // address lines
  subject: string;
  salutation: string;
  paragraphs: string[];
  closing: string;
}

export interface ApplicationDocs {
  cover_letter: CoverLetter;
  cv: StructuredCv | null; // null = original CV is fine
  cv_changes: string[];
}
