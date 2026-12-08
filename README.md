# Frankfurt job search dashboard

A private web dashboard (Chrome and Safari, Mac and Windows) that:

1. **Collects** Frankfurt-area jobs from the last 30 days every morning.
2. **Scores** each job 0–100 for fit with Claude, against her criteria and CV, and pulls out work mode, hours, industry, language and her concrete day-to-day responsibility.
3. Lets her **review** jobs (hover for the verdict, click for the full posting), **discard**, **save** or **apply**.
4. On **Apply**, Claude writes a tailored cover letter and, if it helps, a tailored CV. Both render in a fixed design and download as PDF.

## Where jobs come from

| Source | How | Notes |
|---|---|---|
| Bundesagentur für Arbeit (Jobsuche API) | automatic | Largest German job database; includes many postings also on StepStone, Indeed and company sites. |
| Arbeitnow | automatic | Many English-speaking jobs in Germany. |
| Adzuna | automatic, optional | Aggregator. Needs a free API key. |
| Company career pages on Greenhouse, Lever, Personio | automatic | Add company names on the Profile page. |
| LinkedIn, Xing, Indeed, StepStone, Facebook groups | **manual** "Add job" | These sites forbid automated collection. Paste the job text (and link); it is scored like the rest. |

## Architecture

- `src/`: React + Vite single-page app, hosted on Cloudflare Workers (static assets, `wrangler.jsonc`); works on any static host.
- `supabase/migrations/`: Postgres schema with row-level security, plus the daily `pg_cron` schedule.
- `supabase/functions/api/`: one Edge Function (Deno) with a route per task, `POST /functions/v1/api/<route>`:
  - `collect-jobs`: fetches all sources, de-duplicates, stores, starts scoring.
  - `score-jobs`: scores pending jobs (also runs every 30 minutes by cron).
  - `generate-application`: cover letter + tailored CV for one job.
  - `import-job`: manual import from pasted text or a public link.
  - `parse-cv`: turns pasted CV text into the structure the CV template uses.
- Claude models, with structured outputs: `claude-haiku-5-5` scores and extracts jobs (a fraction of a cent per job); `claude-opus-5-5` writes letters and tailors the CV (roughly 5–10 cents per application). Letters are always in English.
- Without `ANTHROPIC_API_KEY`, collection still works and jobs wait unscored until a key is added.
- The fit score is computed from Claude's six sub-scores and the weights on the Profile page, so changing weights re-ranks instantly without re-scoring.
- PDFs use the browser's print engine ("Save as PDF"), so the HTML/CSS templates in `src/templates/` print exactly as designed in both Chrome and Safari.

## Setup

1. **Supabase project**: create one (region Frankfurt, `eu-central-1`) and run both files in `supabase/migrations/` in the SQL editor (or `supabase db push`).
2. **Users**: in Supabase > Authentication > Users, add a user (email + password) for each person, then:
   ```sql
   insert into public.app_users (email) values ('her@example.com'), ('you@example.com');
   ```
   Turn off public sign-ups under Authentication > Sign In / Providers.
3. **Function secrets** (Supabase > Edge Functions > Secrets):
   - `ANTHROPIC_API_KEY`: from console.anthropic.com.
   - `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`: optional, from developer.adzuna.com.
4. **Deploy the function**: `supabase functions deploy api --project-ref <ref>` (uses `supabase/config.toml`; the function checks the signed-in user itself).
5. **Cron**: in the SQL editor, once:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'cron_secret');
   ```
6. **Dashboard**: in Cloudflare, Workers & Pages > Create > Import a repository, pick this repo. Build command `npm run build`, deploy command `npx wrangler deploy`. `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public publishable key) come from `.env.production`; SPA fallback and headers come from `wrangler.jsonc` and `public/_headers`. Manual deploy: `npm run deploy` after `npx wrangler login`. `netlify.toml` is legacy and can be deleted once the Netlify site is retired.
7. Sign in, open **Profile & criteria**, paste her CV, click **Structure CV for the PDF template**, set criteria and search terms, **Save**. Then **Find new jobs** on the Jobs page.

Verify: after step 7, the Jobs page shows new jobs within a minute, and scores appear as the background scoring finishes (use **Score N waiting** to speed it up).

## Local development

```bash
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm install
npm run dev                  # dashboard on http://localhost:5173
npm test                     # unit tests
npx deno check supabase/functions/api/index.ts
```

## Matching the Adobe design

The letter and CV layouts live in `src/templates/letter.ts` and `src/templates/cv.ts`, with fonts and colours in `src/templates/shared.ts`. They are placeholders until they are matched to PDF exports of the InDesign/Illustrator originals.

## Apply with Claude (Windows + Edge)

Fills a job portal's application form in Edge from her master profile, uploads her CV and a cover letter, and **stops before Submit** so Josh can review and press Submit himself.

Pieces:
- **Master profile** and **cover letter template**: Settings > "Apply automation" (stored in `profile.candidate.applyProfile` / `letterTemplate`, not in the repo, because they hold personal data). Values starting with `TODO` are gaps; Claude asks instead of guessing.
- **Files**: her CV PDF (uploaded unchanged) and the *letter base* PDF (her letter design with only the header, made with `python3 scripts/make_letter_base.py "Cover letter.pdf" letter-base.pdf`). Both are uploaded on the Settings page into the private Storage bucket `application-files` via the `apply-files` Edge Function.
- **Cover letter**: the template with only `{{company}}`, `{{role}}` and `{{salutation_name}}` swapped, drawn onto the letter base in the browser with pdf-lib (`src/lib/applyLetter.ts`, fonts in `public/fonts`). A letter from "Write tailored letter" can be used instead.
- **Skill**: `skills/apply-job/SKILL.md`, saved as a Claude skill in Josh's account so Claude Desktop uses it.

Flow: job > **Apply with Claude** > **Prepare application** > check the letter PDF > **Copy message for Claude** > paste into Claude Desktop (Claude in Chrome connected to Edge) > Claude fills the form and stops > review, Submit > **I submitted it: mark as applied**.

The file links in the message are signed Storage URLs valid for 3 hours; the skill fetches them inside the portal page and attaches them to the file inputs.

Deploy the function: `supabase functions deploy apply-files --project-ref <ref>` (no secrets needed; it creates the bucket on first use).
