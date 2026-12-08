// Files for the apply skill, kept in a private Storage bucket.
// The skill uploads them into job portals from short-lived signed URLs, so nothing is public.
// Body: { "action": "status" }
//     | { "action": "upload", "kind": "cv" | "letter_base" | "references", "pdf": <base64> }
//     | { "action": "base-url" }                               -> signed URL of the letter base
//     | { "action": "stage", "job_id": string, "pdf": <base64> } -> stores the job's letter, returns signed URLs
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Handler } from "../_shared/supabase.ts";
import { json } from "../_shared/supabase.ts";

export const BUCKET = "application-files";
const FILES = { cv: "cv.pdf", letter_base: "letter-base.pdf", references: "references.pdf" } as const;
/** Long enough for one apply session including a slow multi-page portal. */
const URL_TTL_SECONDS = 3 * 60 * 60;
const MAX_BYTES = 5 * 1024 * 1024;

async function ensureBucket(db: SupabaseClient) {
  const { data } = await db.storage.getBucket(BUCKET);
  if (data) return;
  const { error } = await db.storage.createBucket(BUCKET, { public: false, fileSizeLimit: MAX_BYTES });
  if (error && !/already exists/i.test(error.message)) throw error;
}

function decodePdf(b64: unknown): Uint8Array {
  if (typeof b64 !== "string" || !b64) throw new Error("pdf (base64) is required");
  const bytes = Uint8Array.from(atob(b64.replace(/^data:[^,]*,/, "")), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_BYTES) throw new Error("PDF is larger than 5 MB");
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error("That file is not a PDF");
  return bytes;
}

async function put(db: SupabaseClient, path: string, bytes: Uint8Array) {
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: true, cacheControl: "0" });
  if (error) throw error;
}

async function signed(db: SupabaseClient, path: string): Promise<string | null> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, URL_TTL_SECONDS);
  return error ? null : data.signedUrl;
}

export const handler: Handler = async (req, db) => {
  const body = await req.json();
  await ensureBucket(db);

  switch (body.action) {
    case "status": {
      const { data, error } = await db.storage.from(BUCKET).list("", { limit: 20 });
      if (error) throw error;
      const names = new Map((data ?? []).map((f) => [f.name, f.updated_at ?? f.created_at]));
      return json({
        cv: names.get(FILES.cv) ?? null,
        letter_base: names.get(FILES.letter_base) ?? null,
        references: names.get(FILES.references) ?? null,
      });
    }
    case "upload": {
      const path = FILES[body.kind as keyof typeof FILES];
      if (!path) return json({ error: 'kind must be "cv", "letter_base" or "references"' }, 400);
      await put(db, path, decodePdf(body.pdf));
      return json({ ok: true });
    }
    case "base-url": {
      const url = await signed(db, FILES.letter_base);
      if (!url) return json({ error: "Upload the letter base PDF on the Settings page first." }, 400);
      return json({ url });
    }
    case "stage": {
      const jobId = String(body.job_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(jobId)) return json({ error: "job_id is required" }, 400);
      const letterPath = `letters/${jobId}.pdf`;
      await put(db, letterPath, decodePdf(body.pdf));
      const cv = await signed(db, FILES.cv);
      if (!cv) return json({ error: "Upload her CV PDF on the Settings page first." }, 400);
      const letter = await signed(db, letterPath);
      const references = await signed(db, FILES.references); // optional: null until she uploads it
      const expires_at = new Date(Date.now() + URL_TTL_SECONDS * 1000).toISOString();
      return json({ cv, letter, references, expires_at });
    }
    default:
      return json({ error: `Unknown action "${body.action}"` }, 400);
  }
};
