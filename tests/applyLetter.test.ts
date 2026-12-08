import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { cleanRole, defaultVars, fill, letterFromTemplate, profileGaps, renderLetterPdf, wrap } from "../src/lib/applyLetter";

const template = {
  subject: "Motivation Letter | {{role}} at {{company}}",
  salutation: "Dear {{salutation_name}},",
  paragraphs: ["I am applying for the {{role}} position at {{company}}.", "Second paragraph stays as she wrote it."],
  closing: "Sincerely",
};

describe("letter template", () => {
  it("cleans gender suffixes from titles", () => {
    expect(cleanRole("Recruiter (m/w/d)")).toBe("Recruiter");
    expect(cleanRole("HR Assistant (all genders)")).toBe("HR Assistant");
    expect(cleanRole("Payroll Specialist [m/f/d]")).toBe("Payroll Specialist");
    expect(cleanRole("Team Lead (Customer Success)")).toBe("Team Lead (Customer Success)");
  });

  it("swaps only company, role and salutation", () => {
    const vars = defaultVars({ title: "Payroll Specialist (m/w/d)", company: "ACME GmbH" });
    const l = letterFromTemplate(template, vars);
    expect(l.subject).toBe("Motivation Letter | Payroll Specialist at ACME GmbH");
    expect(l.salutation).toBe("Dear ACME GmbH Hiring Team,");
    expect(l.paragraphs[0]).toBe("I am applying for the Payroll Specialist position at ACME GmbH.");
    expect(l.paragraphs[1]).toBe(template.paragraphs[1]);
    expect(fill("{{unknown}}", vars)).toBe("{{unknown}}");
  });

  it("wraps words to the width", () => {
    const lines = wrap("aa bb cc dd", 5, (s) => s.length);
    expect(lines).toEqual([["aa", "bb"], ["cc", "dd"]]);
  });

  it("lists profile gaps", () => {
    expect(profileGaps({ a: "TODO: x", b: { c: ["ok", "2019 (TODO: month)"] }, d: false })).toEqual(["a", "b.c[1]"]);
  });
});

const base = process.env.LETTER_BASE;
describe.skipIf(!base || !existsSync(base))("letter PDF", () => {
  it("renders onto the letter base", async () => {
    const t = JSON.parse(readFileSync(process.env.LETTER_TEMPLATE!, "utf8"));
    const letter = letterFromTemplate(t, defaultVars({ title: "Recruiter (m/w/d)", company: "Peak One" }));
    const r = await renderLetterPdf(letter, "Alondra Ramos Lopez", readFileSync(base!), {
      regular: readFileSync("public/fonts/LiberationSans-Regular.ttf"),
      bold: readFileSync("public/fonts/LiberationSans-Bold.ttf"),
    });
    expect(r.overflow).toBe(false);
    writeFileSync(process.env.LETTER_OUT!, r.bytes);
  });
});
