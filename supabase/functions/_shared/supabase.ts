import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Profile } from "./types.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Service-role client. Only used server-side after the caller is authorized. */
export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/**
 * Allows the scheduled cron call (x-cron-secret) or a signed-in user listed in app_users.
 * Returns an error Response when the caller is not allowed.
 */
export async function authorize(req: Request, db: SupabaseClient): Promise<Response | null> {
  const given = req.headers.get("x-cron-secret");
  if (given) {
    const { data: ok } = await db.rpc("check_cron_secret", { candidate: given });
    return ok === true ? null : json({ error: "Bad cron secret" }, 401);
  }

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in" }, 401);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user?.email) return json({ error: "Not signed in" }, 401);
  const { data: allowed } = await db
    .from("app_users")
    .select("email")
    .ilike("email", data.user.email)
    .maybeSingle();
  if (!allowed) return json({ error: "This account is not allowed to use the app" }, 403);
  return null;
}

export async function loadProfile(db: SupabaseClient): Promise<Profile> {
  const { data, error } = await db.from("profile").select("candidate, criteria, search").eq("id", 1).single();
  if (error) throw new Error(`Could not load profile: ${error.message}`);
  return data as Profile;
}

export type Handler = (req: Request, db: SupabaseClient) => Promise<Response>;

/** Wraps a handler with CORS preflight, auth and error handling. */
export function serve(handler: Handler) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    const db = adminClient();
    const denied = await authorize(req, db);
    if (denied) return denied;
    try {
      return await handler(req, db);
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });
}
