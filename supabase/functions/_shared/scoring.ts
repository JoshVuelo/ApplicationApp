// Deterministic fit score from Claude's per-criterion sub-scores and the user's weights.
// Computed client-side too, so changing weights re-ranks jobs instantly without re-scoring.
import type { CriterionWeights, JobAnalysis, SearchSettings } from "./types.ts";

export const CRITERIA_KEYS: (keyof CriterionWeights)[] = [
  "workMode",
  "hours",
  "industry",
  "responsibilities",
  "language",
  "seniority",
  "pay",
];

/** Score capped at this value when a dealbreaker is hit. */
export const DEALBREAKER_CAP = 15;

export function fitScore(analysis: JobAnalysis | null, weights: CriterionWeights): number | null {
  if (!analysis) return null;
  let total = 0;
  let weightSum = 0;
  for (const key of CRITERIA_KEYS) {
    const w = Math.max(0, weights[key] ?? 0);
    const s = sub(analysis, key);
    total += w * s;
    weightSum += w;
  }
  const average = weightSum === 0 ? 5 : total / weightSum;
  // Core-fit gate: English, remote and good pay can't make up for work she doesn't want or
  // can't do, or the wrong level. Below 5 on responsibilities or seniority the score shrinks.
  const core = Math.min(sub(analysis, "responsibilities"), sub(analysis, "seniority"));
  const gate = core >= 5 ? 1 : 0.3 + (0.7 * core) / 5;
  const score = Math.round(average * gate * 10);
  return analysis.dealbreaker?.trim() ? Math.min(score, DEALBREAKER_CAP) : score;
}

function sub(analysis: JobAnalysis, key: keyof CriterionWeights): number {
  return Math.min(10, Math.max(0, analysis.sub_scores?.[key] ?? 5));
}

/** Normalised key used to merge the same posting found on several sources. */
export function dedupeKey(title: string, company: string): string {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\((m|w|f|d|x)(\s*\/\s*(m|w|f|d|x))*\)/g, "")
      .replace(/\b(gmbh|ag|se|kg|inc|ltd|llc|co)\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${norm(title)}|${norm(company)}`;
}

export function titleExcluded(title: string, excludeWords: string[]): boolean {
  const t = title.toLowerCase();
  return excludeWords.some((w) => w.trim() && t.includes(w.trim().toLowerCase()));
}

const DE_WORDS = /(?<![\p{L}])(und|der|die|das|mit|für|wir|sie|ihre|eine|von|zu|bei|auf|ist|sind|oder|deine|dich|du)(?![\p{L}])/gu;
const EN_WORDS = /(?<![\p{L}])(and|the|with|for|we|you|your|our|of|to|is|are|or|will)(?![\p{L}])/gu;

/** True when a posting's text is mostly German. Needs some text to judge; short or empty texts return false. */
export function isGermanText(text: string): boolean {
  if (!text || text.length < 300) return false;
  const t = text.toLowerCase();
  const de = t.match(DE_WORDS)?.length ?? 0;
  const en = t.match(EN_WORDS)?.length ?? 0;
  return de > en;
}

function startsWord(title: string, stem: string): boolean {
  const esc = stem.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return esc !== "" && new RegExp(`(^|[^\\p{L}])${esc}`, "u").test(title.toLowerCase());
}

/**
 * Why a job is skipped before scoring (no Claude call), or null to score it.
 * Checked on the stored text, so a skipped job can still be scored by hand from the dashboard.
 */
export function prefilterReason(job: { title: string; description?: string | null }, s: SearchSettings): string | null {
  if (titleExcluded(job.title, s.excludeTitleWords)) return "Title contains an excluded word";
  const must = (s.titleMustInclude ?? []).filter((w) => w.trim());
  if (must.length && !must.some((w) => startsWord(job.title, w))) return "Title matches none of her role words";
  if (s.skipGermanPostings && isGermanText(job.description ?? "")) return "Posting is written in German";
  return null;
}
