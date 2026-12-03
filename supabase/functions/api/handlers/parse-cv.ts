// Turns pasted CV text into the structured CV used by the PDF template.
// Body: { "text": string }
import type { Handler } from "../../_shared/supabase.ts";
import { json } from "../../_shared/supabase.ts";
import { claudeJson, cvSchema } from "../../_shared/claude.ts";
import type { StructuredCv } from "../../_shared/types.ts";

export const handler: Handler = async (req) => {
  const { text } = await req.json();
  if (!text || String(text).length < 100) return json({ error: "Paste the full CV text." }, 400);
  const cv = await claudeJson<StructuredCv>({
    system:
      "Convert the CV into the given structure. Keep wording and facts exactly as written; do not add, embellish or drop anything. Use empty strings for missing fields. Put certifications, volunteering, publications and similar sections into extras.",
    user: String(text),
    schema: cvSchema,
    effort: "low",
  });
  return json({ cv });
};
