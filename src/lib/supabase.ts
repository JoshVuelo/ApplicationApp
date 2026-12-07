import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);
export const supabase = createClient(url ?? "http://localhost", key ?? "missing");

/** Calls an Edge Function and returns its JSON, throwing the function's error message on failure. */
export async function callFunction<T>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  // "apply-files" is its own Edge Function; everything else is a route of "api".
  const path = name === "apply-files" ? name : `api/${name}`;
  const { data, error } = await supabase.functions.invoke(path, { body });
  if (error) {
    let message = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        message = (await ctx.json()).error ?? message;
      } catch {
        /* keep default message */
      }
    }
    throw new Error(message);
  }
  return data as T;
}
