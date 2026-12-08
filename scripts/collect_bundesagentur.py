"""Daily Bundesagentur fuer Arbeit (Jobsuche API) collector. Runs in the GitHub Action because the
API refuses requests from Supabase's servers. Uses the dashboard's search terms, location and radius,
and fetches full descriptions only for jobs the dashboard doesn't have yet.

Env: SUPABASE_URL, CRON_SECRET. Docs: https://github.com/bundesAPI/jobsuche-api
"""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

BASE = "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service"
SEARCH_PATHS = ["/pc/v6/jobs", "/pc/v4/app/jobs", "/pc/v4/jobs"]
DETAIL_PATHS = ["/pc/v4/jobdetails/{}", "/pc/v3/jobdetails/{}"]
MAX_DETAILS = 200  # per run, to stay polite
HEADERS = {"X-API-Key": "jobboerse-jobsuche", "Accept": "application/json"}

INGEST = os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/api/ingest-jobs"
CRON = {"x-cron-secret": os.environ["CRON_SECRET"], "Content-Type": "application/json"}


def get(url, headers):
    # The API gateway answers Python's urllib with 403 "No match found for request" but accepts curl,
    # which is what the API's own docs use, so requests go through the curl binary.
    args = ["curl", "-sS", "-m", "60", "-w", "\n%{http_code}"]
    for k, v in headers.items():
        args += ["-H", f"{k}: {v}"]
    out = subprocess.run(args + [url], capture_output=True, text=True, check=True).stdout
    body, _, status = out.rpartition("\n")
    if status != "200":
        raise RuntimeError(f"HTTP {status}: {body[:120]}")
    return json.loads(body)


def dashboard(method, body=None):
    req = urllib.request.Request(INGEST, method=method, headers=CRON, data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def search(params):
    last = None
    for path in SEARCH_PATHS:
        try:
            return get(f"{BASE}{path}?{urllib.parse.urlencode(params)}", HEADERS)
        except Exception as e:
            last = e
    raise last


def description(refnr):
    code = base64.b64encode(refnr.encode()).decode()
    for path in DETAIL_PATHS:
        try:
            d = get(BASE + path.format(code), HEADERS)
            text = d.get("stellenangebotsBeschreibung") or d.get("stellenbeschreibung") or ""
            if text:
                return text
        except Exception:
            continue
    return ""


def main():
    s = dashboard("GET")["search"]
    jobs, seen = {}, set()
    for term in s.get("keywords") or [""]:
        params = {"wo": s.get("location", "Frankfurt am Main"), "umkreis": s.get("radiusKm", 30),
                  "veroeffentlichtseit": min(100, s.get("days", 30)), "angebotsart": 1, "page": 1, "size": 100}
        if term:
            params["was"] = term
        try:
            data = search(params)
        except Exception as e:
            print(f"{term!r}: ERROR {e!r}", file=sys.stderr)
            continue
        found = data.get("stellenangebote") or []
        print(f"{term!r}: {len(found)} jobs")
        for j in found:
            ref = j.get("refnr") or j.get("referenznummer")
            if not ref or ref in seen:
                continue
            seen.add(ref)
            ort = j.get("arbeitsort") or {}
            jobs[ref] = {
                "source": "bundesagentur", "source_id": ref,
                "url": j.get("externeUrl") or f"https://www.arbeitsagentur.de/jobsuche/jobdetail/{urllib.parse.quote(ref)}",
                "title": j.get("titel") or j.get("beruf") or "", "company": j.get("arbeitgeber") or "",
                "location": " ".join(str(x) for x in [ort.get("plz"), ort.get("ort"), ort.get("region")] if x),
                "description": "", "posted_at": j.get("aktuelleVeroeffentlichungsdatum") or None,
            }
        time.sleep(1)

    known = set(dashboard("POST", {"known": {"source": "bundesagentur", "ids": list(jobs)}})["known"])
    new = [j for ref, j in jobs.items() if ref not in known]
    for j in new[:MAX_DETAILS]:
        j["description"] = description(j["source_id"])
        time.sleep(0.5)
    print(f"{len(jobs)} found, {len(new)} new, descriptions for {sum(1 for j in new if j['description'])}")
    print(json.dumps(dashboard("POST", {"jobs": new})))


if __name__ == "__main__":
    main()
