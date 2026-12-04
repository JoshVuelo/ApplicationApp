export function daysAgo(iso: string | null): string {
  if (!iso) return "";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (Number.isNaN(d)) return "";
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  return `${d} days ago`;
}

export const WORK_MODE_LABEL: Record<string, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "Work mode ?",
};
export const HOURS_LABEL: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  both: "Full/part-time",
  unknown: "Hours ?",
};
export const LANG_LABEL: Record<string, string> = {
  english: "English",
  german: "German",
  both: "English + German",
  unknown: "Language ?",
};

export function scoreClass(score: number | null): string {
  if (score === null) return "score pending";
  if (score >= 75) return "score high";
  if (score >= 55) return "score mid";
  return "score low";
}

export function sourceLabel(source: string): string {
  if (source === "bundesagentur") return "Arbeitsagentur";
  if (source === "linkedin") return "LinkedIn";
  if (source === "indeed") return "Indeed";
  if (source.startsWith("manual:")) return source.slice(7);
  return source.replace(/^(greenhouse|lever|personio):/, "");
}
