"""Daily Indeed + Google Jobs collector: scrapes Indeed and Google Jobs (via JobSpy) with the dashboard's search terms
and sends the jobs to the dashboard's ingest-jobs route. Runs as a GitHub Action.

Env: SUPABASE_URL, CRON_SECRET (the Vault secret `cron_secret`).
"""
import json
import math
import os
import sys
import urllib.request

from jobspy import scrape_jobs

API = os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/api/ingest-jobs"
HEADERS = {"x-cron-secret": os.environ["CRON_SECRET"], "Content-Type": "application/json"}
STATES = {"HE": "Hessen", "RP": "Rheinland-Pfalz", "BW": "Baden-Württemberg", "BY": "Bayern"}


def call(method, body=None):
    req = urllib.request.Request(API, method=method, headers=HEADERS,
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def text(v):
    return "" if v is None or (isinstance(v, float) and math.isnan(v)) else str(v)


SITES = {
    # Google Jobs aggregates many boards (StepStone, Xing, company sites) that have no API of their own.
    "indeed": lambda term, s, miles: dict(site_name=["indeed"], search_term=term, country_indeed="germany", distance=miles,
                                          location=s.get("location", "Frankfurt am Main"), results_wanted=100,
                                          hours_old=int(s.get("days", 30)) * 24, description_format="markdown"),
    "google": lambda term, s, miles: dict(site_name=["google"], results_wanted=30, description_format="markdown",
                                          google_search_term=f"{term} jobs near {s.get('location', 'Frankfurt am Main')} since last week"),
}


def main():
    s = call("GET")["search"]
    terms = s.get("keywords") or [""]
    miles = max(5, round(s.get("radiusKm", 30) / 1.609))
    for site, args in SITES.items():
        jobs, seen = [], set()
        for term in terms:
            try:
                df = scrape_jobs(**args(term, s, miles))
            except Exception as e:  # one failing term shouldn't stop the rest
                print(f"{site} {term!r}: ERROR {e!r}", file=sys.stderr)
                continue
            print(f"{site} {term!r}: {len(df)} jobs")
            for _, j in df.iterrows():
                sid = text(j.get("id"))
                if not sid or sid in seen:
                    continue
                seen.add(sid)
                loc = text(j.get("location"))
                for code, name in STATES.items():
                    loc = loc.replace(f", {code},", f", {name},")
                posted = j.get("date_posted")
                jobs.append({
                    "source": site, "source_id": sid, "url": text(j.get("job_url_direct")) or text(j.get("job_url")),
                    "title": text(j.get("title")), "company": text(j.get("company")), "location": loc,
                    "description": text(j.get("description")),
                    "posted_at": posted.isoformat() if hasattr(posted, "isoformat") else None,
                })
        try:
            print(site, json.dumps(call("POST", {"jobs": jobs})))
        except Exception as e:  # keep going so one site's failure doesn't block the other
            print(f"{site}: sending jobs failed: {e!r}", file=sys.stderr)


if __name__ == "__main__":
    main()
