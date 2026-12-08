// Job sources that allow automated access. LinkedIn, Xing, Indeed, StepStone and Facebook
// forbid scraping, so those come in through manual import (the import-job route).
import type { SearchSettings } from "./types.ts";

export interface RawJob {
  source: string;
  source_id: string;
  url: string;
  title: string;
  company: string;
  location: string;
  description: string;
  posted_at: string | null;
}

export interface SourceResult {
  source: string;
  jobs: RawJob[];
  error?: string;
}

const UA = { "User-Agent": "job-search-dashboard/0.1 (personal use)" };

const FRANKFURT_AREA =
  /frankfurt|offenbach|eschborn|bad homburg|oberursel|neu-isenburg|dreieich|langen|bad vilbel|kronberg|k[öo]nigstein|hanau|darmstadt|wiesbaden|mainz|r[üu]sselsheim|sulzbach|kelsterbach|hofheim|friedrichsdorf|maintal|rhein-main|hessen|hesse/i;
const REMOTE_GERMANY = /remote|home ?office|work from home/i;

export function isFrankfurtArea(location: string, allowRemote = true): boolean {
  if (FRANKFURT_AREA.test(location)) return true;
  return allowRemote && REMOTE_GERMANY.test(location) && /germany|deutschland|europe|emea|dach/i.test(location);
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function withinDays(iso: string | null, days: number): boolean {
  if (!iso) return true;
  const t = Date.parse(iso);
  return Number.isNaN(t) || Date.now() - t <= days * 86_400_000;
}

async function getJson(url: string, headers: Record<string, string> = {}, customUa = true): Promise<any> {
  const res = await fetch(url, { headers: { ...(customUa ? UA : {}), Accept: "application/json", ...headers } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${new URL(url).host}`);
  return res.json();
}

// ---------- Bundesagentur für Arbeit (Jobsuche API) ----------
// Public API, also lists many postings that appear on StepStone, Indeed and company sites.
const BA_BASE = "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service";
const BA_KEY = { "X-API-Key": "jobboerse-jobsuche" };

export async function fetchBundesagentur(s: SearchSettings): Promise<SourceResult> {
  const jobs: RawJob[] = [];
  const terms = s.keywords.length ? s.keywords : [""];
  try {
    for (const term of terms) {
      for (let page = 1; page <= 3; page++) {
        const q = new URLSearchParams({
          wo: s.location,
          umkreis: String(s.radiusKm),
          veroeffentlichtseit: String(s.days),
          angebotsart: "1",
          page: String(page),
          size: "100",
        });
        if (term) q.set("was", term);
        const data = await getJson(`${BA_BASE}/pc/v4/jobs?${q}`, BA_KEY, false);
        const list: any[] = data.stellenangebote ?? [];
        for (const j of list) {
          const ort = j.arbeitsort ?? {};
          jobs.push({
            source: "bundesagentur",
            source_id: j.refnr,
            url: j.externeUrl || `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(j.refnr)}`,
            title: j.titel ?? j.beruf ?? "",
            company: j.arbeitgeber ?? "",
            location: [ort.plz, ort.ort, ort.region].filter(Boolean).join(" "),
            description: "", // filled lazily before scoring (see baDescription)
            posted_at: j.aktuelleVeroeffentlichungsdatum ?? j.eintrittsdatum ?? null,
          });
        }
        if (list.length < 100) break;
      }
    }
    return { source: "bundesagentur", jobs };
  } catch (e) {
    return { source: "bundesagentur", jobs, error: String(e) };
  }
}

/** The search endpoint returns no description; fetch it per job, only for jobs we will score. */
export async function baDescription(refnr: string): Promise<string> {
  const encoded = btoa(refnr);
  for (const path of [`/pc/v4/jobdetails/${encoded}`, `/pc/v2/jobdetails/${encoded}`]) {
    try {
      const d = await getJson(`${BA_BASE}${path}`, BA_KEY, false);
      const text = d.stellenangebotsBeschreibung ?? d.stellenbeschreibung ?? d.beschreibung;
      if (text) return htmlToText(String(text));
    } catch {
      // try next path
    }
  }
  return "";
}

/** True when no keywords are set or the text contains one of them (case-insensitive, whole words). */
export function matchesKeywords(text: string, keywords: string[]): boolean {
  const terms = keywords.map((k) => k.trim()).filter(Boolean);
  if (!terms.length) return true;
  const t = text.toLowerCase();
  return terms.some((k) => new RegExp(`(^|[^\\p{L}])${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(t));
}

// ---------- Arbeitnow (free, many English-speaking jobs in Germany) ----------
export async function fetchArbeitnow(s: SearchSettings): Promise<SourceResult> {
  const jobs: RawJob[] = [];
  try {
    for (let page = 1; page <= 10; page++) {
      const data = await getJson(`https://www.arbeitnow.com/api/job-board-api?page=${page}`);
      const list: any[] = data.data ?? [];
      let tooOld = 0;
      for (const j of list) {
        const posted = j.created_at ? new Date(j.created_at * 1000).toISOString() : null;
        if (!withinDays(posted, s.days)) {
          tooOld++;
          continue;
        }
        const location = `${j.location ?? ""}${j.remote ? " (Remote, Germany)" : ""}`;
        if (!isFrankfurtArea(location)) continue;
        // Arbeitnow has no search: it returns every job. Keep only those matching a search term.
        if (!matchesKeywords(`${j.title} ${(j.tags ?? []).join(" ")} ${j.description ?? ""}`, s.keywords)) continue;
        jobs.push({
          source: "arbeitnow",
          source_id: j.slug,
          url: j.url,
          title: j.title,
          company: j.company_name ?? "",
          location,
          description: htmlToText(j.description ?? ""),
          posted_at: posted,
        });
      }
      if (!list.length || tooOld === list.length || !data.links?.next) break;
    }
    return { source: "arbeitnow", jobs };
  } catch (e) {
    return { source: "arbeitnow", jobs, error: String(e) };
  }
}

// ---------- Adzuna (aggregator; needs free API key) ----------
export async function fetchAdzuna(s: SearchSettings): Promise<SourceResult> {
  const appId = Deno.env.get("ADZUNA_APP_ID");
  const appKey = Deno.env.get("ADZUNA_APP_KEY");
  if (!appId || !appKey) {
    const missing = [!appId && "ADZUNA_APP_ID", !appKey && "ADZUNA_APP_KEY"].filter(Boolean).join(", ");
    return { source: "adzuna", jobs: [], error: `Edge Function secret not set: ${missing}` };
  }
  const jobs: RawJob[] = [];
  try {
    for (const term of s.keywords.length ? s.keywords : [""]) {
      for (let page = 1; page <= 2; page++) {
        const q = new URLSearchParams({
          app_id: appId,
          app_key: appKey,
          where: s.location,
          distance: String(s.radiusKm),
          max_days_old: String(s.days),
          results_per_page: "50",
          sort_by: "date",
        });
        if (term) q.set("what", term);
        const data = await getJson(`https://api.adzuna.com/v1/api/jobs/de/search/${page}?${q}`);
        const list: any[] = data.results ?? [];
        for (const j of list) {
          jobs.push({
            source: "adzuna",
            source_id: String(j.id),
            url: j.redirect_url,
            title: htmlToText(j.title ?? ""),
            company: j.company?.display_name ?? "",
            location: j.location?.display_name ?? "",
            description: htmlToText(j.description ?? ""), // Adzuna truncates descriptions
            posted_at: j.created ?? null,
          });
        }
        if (list.length < 50) break;
      }
    }
    return { source: "adzuna", jobs };
  } catch (e) {
    return { source: "adzuna", jobs, error: String(e) };
  }
}

// ---------- Company career boards ----------
export async function fetchGreenhouse(board: string, s: SearchSettings): Promise<SourceResult> {
  const source = `greenhouse:${board}`;
  try {
    const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`);
    const jobs: RawJob[] = (data.jobs ?? [])
      .filter((j: any) => isFrankfurtArea(j.location?.name ?? "") && withinDays(j.updated_at, s.days))
      .map((j: any) => ({
        source,
        source_id: String(j.id),
        url: j.absolute_url,
        title: j.title,
        company: j.company_name ?? board,
        location: j.location?.name ?? "",
        description: htmlToText(decodeEntities(j.content ?? "")),
        posted_at: j.first_published ?? j.updated_at ?? null,
      }));
    return { source, jobs };
  } catch (e) {
    return { source, jobs: [], error: String(e) };
  }
}

export async function fetchLever(company: string, s: SearchSettings): Promise<SourceResult> {
  const source = `lever:${company}`;
  try {
    const data: any[] = await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`);
    const jobs: RawJob[] = data
      .map((j) => ({ j, location: `${j.categories?.location ?? ""} ${j.workplaceType === "remote" ? "Remote Germany" : ""}` }))
      .filter(({ j, location }) => isFrankfurtArea(location) && withinDays(new Date(j.createdAt).toISOString(), s.days))
      .map(({ j, location }) => ({
        source,
        source_id: j.id,
        url: j.hostedUrl,
        title: j.text,
        company,
        location: location.trim(),
        description: [j.descriptionPlain, ...(j.lists ?? []).map((l: any) => `${l.text}\n${htmlToText(l.content ?? "")}`), j.additionalPlain]
          .filter(Boolean)
          .join("\n\n"),
        posted_at: new Date(j.createdAt).toISOString(),
      }));
    return { source, jobs };
  } catch (e) {
    return { source, jobs: [], error: String(e) };
  }
}

export async function fetchPersonio(company: string, s: SearchSettings): Promise<SourceResult> {
  const source = `personio:${company}`;
  try {
    const res = await fetch(`https://${encodeURIComponent(company)}.jobs.personio.de/xml?language=en`, { headers: UA });
    if (!res.ok) throw new Error(`${res.status} for ${company}.jobs.personio.de`);
    const xml = await res.text();
    const tag = (block: string, name: string) =>
      (block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)) ?? [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").trim() ?? "";
    const jobs: RawJob[] = [];
    for (const block of xml.match(/<position>[\s\S]*?<\/position>/g) ?? []) {
      const id = tag(block, "id");
      const offices = [tag(block, "office"), ...(block.match(/<additionalOffice>([\s\S]*?)<\/additionalOffice>/g) ?? [])].join(", ");
      const posted = tag(block, "createdAt") || null;
      if (!isFrankfurtArea(offices) || !withinDays(posted, s.days)) continue;
      const descriptions = (block.match(/<jobDescription>[\s\S]*?<\/jobDescription>/g) ?? [])
        .map((d) => `${tag(d, "name")}\n${htmlToText(tag(d, "value"))}`)
        .join("\n\n");
      jobs.push({
        source,
        source_id: id,
        url: `https://${company}.jobs.personio.de/job/${id}`,
        title: tag(block, "name"),
        company: tag(block, "subcompany") || company,
        location: offices.replace(/<[^>]+>/g, ""),
        description: descriptions,
        posted_at: posted,
      });
    }
    return { source, jobs };
  } catch (e) {
    return { source, jobs: [], error: String(e) };
  }
}

export async function collectAll(s: SearchSettings): Promise<SourceResult[]> {
  const tasks: Promise<SourceResult | null>[] = [
    // Bundesagentur blocks Supabase's servers (403); it is collected by the GitHub Action instead.
    fetchArbeitnow(s),
    fetchAdzuna(s),
    ...s.greenhouseBoards.map((b) => fetchGreenhouse(b, s)),
    ...s.leverCompanies.map((c) => fetchLever(c, s)),
    ...s.personioCompanies.map((c) => fetchPersonio(c, s)),
  ];
  return (await Promise.all(tasks)).filter((r): r is SourceResult => r !== null);
}
