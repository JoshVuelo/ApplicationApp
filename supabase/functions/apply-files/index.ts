// Files for "Apply with Claude": her CV, the letter base and per-job cover letters, in a private bucket.
// Separate from the api function so it deploys on its own. Same auth: signed-in app user only.
import { serve } from "../_shared/supabase.ts";
import { handler } from "./handler.ts";

serve(handler);
