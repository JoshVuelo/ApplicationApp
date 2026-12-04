// Single Edge Function with one route per task: POST /functions/v1/api/<route>.
// One function keeps deploys simple; every route requires a signed-in app user or the cron secret.
import { json, serve, type Handler } from "../_shared/supabase.ts";
import { handler as collectJobs } from "./handlers/collect-jobs.ts";
import { handler as scoreJobs } from "./handlers/score-jobs.ts";
import { handler as generateApplication } from "./handlers/generate-application.ts";
import { handler as importJob } from "./handlers/import-job.ts";
import { handler as parseCv } from "./handlers/parse-cv.ts";
import { handler as ingestJobs } from "./handlers/ingest-jobs.ts";

const routes: Record<string, Handler> = {
  "collect-jobs": collectJobs,
  "score-jobs": scoreJobs,
  "generate-application": generateApplication,
  "import-job": importJob,
  "parse-cv": parseCv,
  "ingest-jobs": ingestJobs,
};

serve(async (req, db) => {
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const handler = routes[route];
  if (!handler) return json({ error: `Unknown route "${route}"` }, 404);
  return handler(req, db);
});
