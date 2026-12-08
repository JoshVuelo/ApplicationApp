"""Daily LinkedIn collector: runs the Apify actor practicaltools/linkedin-jobs once per
dashboard search term and sends the jobs to the dashboard's ingest-jobs route.

Env: SUPABASE_URL, CRON_SECRET, APIFY_TOKEN, BACKFILL ("true" = last 30 days instead of 24h).
Cost: about $0.002 per job with description. Each run is capped at LINKEDIN_DAILY_JOBS
(default 180 = every term daily, ~$11/month; Apify's free plan covers $5 of that).
If the cap covers every term, each term is searched daily over the last 24 hours;
otherwise terms rotate day by day and look back a week.
"""
import json
import os
import sys
import datetime
import urllib.request

ACTOR = "practicaltools~linkedin-jobs"
DAILY_JOBS = int(os.environ.get("LINKEDIN_DAILY_JOBS") or 180)  # the actor returns 10 jobs per page


def ingest_url():
    return os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/api/ingest-jobs"


def http(url, method="GET", body=None, headers=None, timeout=120):
    req = urllib.request.Request(url, method=method, headers={"Content-Type": "application/json", **(headers or {})},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def main():
    token = os.environ.get("APIFY_TOKEN")
    if not token:
        print("APIFY_TOKEN not set; skipping LinkedIn.")
        return
    cron = {"x-cron-secret": os.environ["CRON_SECRET"]}
    s = http(ingest_url(), headers=cron)["search"]
    backfill = os.environ.get("BACKFILL", "").lower() == "true"
    miles = min(100, max(5, round(s.get("radiusKm", 30) / 1.609)))
    run_url = f"https://api.apify.com/v2/acts/{ACTOR}/run-sync-get-dataset-items?token={token}&timeout=280"

    terms = s.get("keywords") or []
    pages = max(1, DAILY_JOBS // 10)
    daily_all = pages >= len(terms)
    if backfill or daily_all:
        todays = terms  # one-off: every term, 1 page each
    else:  # rotate: `pages` terms per day, 1 page (10 newest jobs) each
        start = (datetime.date.today().toordinal() * pages) % max(1, len(terms))
        todays = [terms[(start + i) % len(terms)] for i in range(min(pages, len(terms)))]
    # Second pass: remote-only jobs anywhere in Germany, a few terms per day (LINKEDIN_REMOTE_TERMS, ~$3/month at 5).
    remote_n = 0 if backfill else min(len(terms), int(os.environ.get("LINKEDIN_REMOTE_TERMS") or 5))
    rstart = (datetime.date.today().toordinal() * max(1, remote_n)) % max(1, len(terms))
    runs = [(t, False) for t in todays] + [(terms[(rstart + i) % len(terms)], True) for i in range(remote_n)]
    jobs, seen = [], set()
    for term, remote in runs:
        actor_input = {
            "keywords": term,
            "location": "Germany" if remote else "Frankfurt am Main, Hesse, Germany",
            "distance": None if remote else miles,
            # Every term daily: last 24h. Rotating: a term comes round every few days, so a week.
            "timePosted": "r2592000" if backfill else ("r86400" if daily_all and not remote else "r604800"),
            **({"workLocation": ["2"]} if remote else {}),
            # Entry, associate and mid-senior only: no internships, directors or executives.
            "experienceLevel": ["2", "3", "4"],
            "sortBy": "DD",
            "maxPages": 1,
            "fetchDescription": True,
        }
        actor_input = {k: v for k, v in actor_input.items() if v is not None}
        try:
            items = http(run_url, "POST", actor_input, timeout=300)
        except Exception as e:  # one failing term shouldn't stop the rest
            print(f"{term!r}: ERROR {e!r}", file=sys.stderr)
            continue
        print(f"{term!r}{' (remote, Germany)' if remote else ''}: {len(items)} jobs")
        for j in items:
            jid = str(j.get("jobId") or "")
            if not jid or jid in seen:
                continue
            seen.add(jid)
            jobs.append({
                "source": "linkedin", "source_id": jid, "url": j.get("url") or f"https://www.linkedin.com/jobs/view/{jid}",
                "title": j.get("title") or "", "company": j.get("company") or "", "location": (j.get("location") or "") + (" (Remote, Germany)" if remote else ""),
                "description": j.get("description") or "", "posted_at": j.get("datePosted") or None,
            })
    print(json.dumps(http(ingest_url(), "POST", {"jobs": jobs}, headers=cron)))


if __name__ == "__main__":
    main()
