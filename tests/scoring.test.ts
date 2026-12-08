import { describe, expect, it } from "vitest";
import { dedupeKey, fitScore, isGermanText, prefilterReason, titleExcluded } from "../supabase/functions/_shared/scoring";
import { htmlToText, isFrankfurtArea } from "../supabase/functions/_shared/sources";
import type { CriterionWeights, JobAnalysis } from "../supabase/functions/_shared/types";
import { letterHtml } from "../src/templates/letter";
import { cvHtml } from "../src/templates/cv";

const weights: CriterionWeights = { workMode: 3, hours: 2, industry: 2, responsibilities: 4, language: 5, seniority: 1, pay: 3 };
const analysis = (sub: Partial<CriterionWeights>, dealbreaker = ""): JobAnalysis => ({
  work_mode: "hybrid",
  hours: "full_time",
  industry: "Fintech",
  main_responsibility: "",
  language_required: "english",
  german_level_required: "none",
  posting_language: "en",
  seniority: "mid",
  salary: "",
  pay_estimate: "",
  sub_scores: { workMode: 5, hours: 5, industry: 5, responsibilities: 5, language: 5, seniority: 5, pay: 5, ...sub },
  dealbreaker,
  highlights: [],
  concerns: [],
  verdict: "",
});

describe("fitScore", () => {
  it("shrinks the score when the core fit is poor, however good the rest", () => {
    const all10 = { workMode: 10, hours: 10, industry: 10, responsibilities: 10, language: 10, seniority: 10, pay: 10 };
    const perfectButWrongLevel = fitScore(analysis({ ...all10, seniority: 1 }), weights)!;
    expect(perfectButWrongLevel).toBeLessThan(50);
    expect(fitScore(analysis({ ...all10, responsibilities: 5, seniority: 5 }), weights)).toBeGreaterThan(80);
  });
  it("is the weighted average scaled to 100", () => {
    expect(fitScore(analysis({}), weights)).toBe(50);
    const all10 = { workMode: 10, hours: 10, industry: 10, responsibilities: 10, language: 10, seniority: 10, pay: 10 };
    expect(fitScore(analysis(all10), weights)).toBe(100);
  });
  it("weights the important criteria more", () => {
    const goodLang = fitScore(analysis({ language: 10 }), weights)!;
    const goodSeniority = fitScore(analysis({ seniority: 10 }), weights)!;
    expect(goodLang).toBeGreaterThan(goodSeniority);
  });
  it("caps dealbreakers", () => {
    const all10 = { workMode: 10, hours: 10, industry: 10, responsibilities: 10, language: 10, seniority: 10, pay: 10 };
    expect(fitScore(analysis(all10, "Fluent German required"), weights)).toBe(15);
  });
  it("returns null without analysis", () => {
    expect(fitScore(null, weights)).toBeNull();
  });
});

describe("dedupeKey", () => {
  it("merges the same posting across sources", () => {
    expect(dedupeKey("Marketing Manager (m/w/d)", "ACME GmbH")).toBe(dedupeKey("Marketing Manager", "Acme"));
  });
});

describe("filters", () => {
  it("excludes titles", () => {
    expect(titleExcluded("Werkstudent Marketing", ["werkstudent"])).toBe(true);
    expect(titleExcluded("Marketing Manager", ["werkstudent"])).toBe(false);
  });
  it("recognises the Frankfurt area", () => {
    expect(isFrankfurtArea("Frankfurt am Main, Hessen")).toBe(true);
    expect(isFrankfurtArea("Eschborn")).toBe(true);
    expect(isFrankfurtArea("Remote, Germany")).toBe(true);
    expect(isFrankfurtArea("Berlin")).toBe(false);
    expect(isFrankfurtArea("Remote, USA")).toBe(false);
  });
  it("converts HTML to text", () => {
    expect(htmlToText("<p>Hello&nbsp;<b>world</b></p><ul><li>One</li><li>Two</li></ul>")).toBe("Hello world\n• One\n• Two");
  });
});

describe("templates", () => {
  const cv = {
    name: "Jane <Doe>",
    headline: "Marketing Manager",
    personal: ["Date of Birth: 01.01.1990", "Place of Birth: Omak, WA, USA"],
    contact: { email: "jane@example.com", location: "Frankfurt" },
    summary: "Summary",
    experience: [{ role: "Manager", organization: "Acme", start: "2020", end: "2024", bullets: ["Did things"] }],
    education: [],
    skills: ["SEO"],
    languages: ["English (native)"],
    extras: [],
  };
  it("escapes content in the CV", () => {
    const html = cvHtml(cv);
    expect(html).toContain("Jane &lt;Doe&gt;");
    expect(html).toContain("<span>Date of Birth:</span><span>01.01.1990</span>");
    expect(html).toContain("@page { size: A4");
  });
  it("renders a letter", () => {
    const html = letterHtml(
      { language: "en", recipient: ["Acme"], subject: "Application", salutation: "Dear Hiring Team,", paragraphs: ["A", "B"], closing: "Kind regards," },
      { candidate: { cvText: "", cv, signatureName: "Jane Doe", address: "Frankfurt" } } as never,
      "Cover Letter - Acme",
    );
    expect(html).toContain("<title>Cover Letter - Acme</title>");
    expect(html.match(/<p>/g)?.length).toBe(3);
    expect(html).toContain("Place of Birth:");
    expect(html).not.toContain("Citizenship");
  });
});

describe("matchesKeywords", () => {
  it("matches search terms at word starts only", async () => {
    const { matchesKeywords } = await import("../supabase/functions/_shared/sources");
    expect(matchesKeywords("Senior Recruiter (m/w/d)", ["recruiter"])).toBe(true);
    expect(matchesKeywords("Payroll-Spezialist", ["Payroll"])).toBe(true);
    expect(matchesKeywords("Staff Site Reliability Engineer", ["Recruiter", "Payroll"])).toBe(false);
    expect(matchesKeywords("anything", [])).toBe(true);
  });
});

describe("prefilterReason", () => {
  const s = {
    keywords: [], location: "", radiusKm: 30, days: 30, greenhouseBoards: [], leverCompanies: [], personioCompanies: [], maxScorePerRun: 60,
    excludeTitleWords: ["Werkstudent"],
    titleMustInclude: ["recruit", "hr", "payroll", "koordinat"],
    skipGermanPostings: true,
  };
  const en = "We are looking for a recruiter to join our team. You will work with the hiring managers and our candidates. ".repeat(5);
  const de = "Wir suchen eine Person für unser Team. Du arbeitest mit den Kollegen und bist für die Planung der Einsätze zuständig. ".repeat(5);

  it("keeps English postings whose title matches a role word", () => {
    expect(prefilterReason({ title: "Senior Recruiter (m/w/d)", description: en }, s)).toBeNull();
    expect(prefilterReason({ title: "HR Generalist", description: en }, s)).toBeNull();
  });
  it("matches word starts only", () => {
    expect(prefilterReason({ title: "Fahrer", description: en }, s)).toMatch(/role words/);
  });
  it("skips titles with no role word, excluded words and German postings", () => {
    expect(prefilterReason({ title: "Software Engineer", description: en }, s)).toMatch(/role words/);
    expect(prefilterReason({ title: "Werkstudent Payroll", description: en }, s)).toMatch(/excluded/);
    expect(prefilterReason({ title: "Payroll Specialist", description: de }, s)).toMatch(/German/);
  });
  it("does not judge language without enough text", () => {
    expect(isGermanText("")).toBe(false);
    expect(prefilterReason({ title: "Payroll Specialist", description: "" }, s)).toBeNull();
  });
});
