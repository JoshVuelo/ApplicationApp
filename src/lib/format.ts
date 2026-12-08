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

/** Platforms a job was found on, first-found first. */
export function jobSources(job: { source: string; sources?: string[] | null }): string[] {
  return job.sources?.length ? job.sources : [job.source];
}

/** Platform group used for tags and the filter (company boards grouped as "Company site"). */
export function platformOf(source: string): string {
  if (/^(greenhouse|lever|personio):/.test(source)) return "Company site";
  if (source.startsWith("manual:")) {
    const host = source.slice(7);
    if (/linkedin/.test(host)) return "LinkedIn";
    if (/xing/.test(host)) return "Xing";
    if (/indeed/.test(host)) return "Indeed";
    if (/stepstone/.test(host)) return "StepStone";
    if (/facebook/.test(host)) return "Facebook";
    return "Imported";
  }
  return sourceLabel(source);
}

export function sourceLabel(source: string): string {
  if (source === "bundesagentur") return "Arbeitsagentur";
  if (source === "linkedin") return "LinkedIn";
  if (source === "indeed") return "Indeed";
  if (source === "google") return "Google Jobs";
  if (source === "careersite") return "Company site";
  if (source === "englishjobs") return "EnglishJobs";
  if (source === "europelanguagejobs") return "Europe Language Jobs";
  if (source === "usajobs") return "USAJOBS";
  if (source === "arbeitnow") return "Arbeitnow";
  if (source === "adzuna") return "Adzuna";
  if (source.startsWith("manual:")) return source.slice(7);
  return source.replace(/^(greenhouse|lever|personio):/, "");
}
