// Deterministic fit score from Claude's per-criterion sub-scores and the user's weights.
// Computed client-side too, so changing weights re-ranks jobs instantly without re-scoring.
import type { CriterionWeights, JobAnalysis } from "./types.ts";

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
    const s = Math.min(10, Math.max(0, analysis.sub_scores?.[key] ?? 5));
    total += w * s;
    weightSum += w;
  }
  const score = weightSum === 0 ? 50 : Math.round((total / weightSum) * 10);
  return analysis.dealbreaker?.trim() ? Math.min(score, DEALBREAKER_CAP) : score;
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
