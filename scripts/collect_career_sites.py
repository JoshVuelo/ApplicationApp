"""Weekly collector for big Frankfurt employers' own career sites, via Firecrawl (free plan: 1,000 credits/month).

Per run: one JSON-extraction scrape per site in career_sites.json (5 credits each), then a markdown scrape
(1 credit) for each new job, capped at MAX_DETAILS. Jobs matching the dashboard's search terms are described
first; the rest wait for next week. About 12 x 5 + 60 = 120 credits a week, so roughly 520 a month.

Env: SUPABASE_URL, CRON_SECRET, FIRECRAWL_API_KEY, optional CAREER_MAX_DETAILS, CAREER_MIN_CREDITS.
"""
import json
import os
import pathlib
import re
import sys
import urllib.request

FC = "https://api.firecrawl.dev/v2"
_key = os.environ.get("FIRECRAWL_API_KEY", "").strip()
if not _key.isascii() or "•" in _key or "*" in _key:
    sys.exit("FIRECRAWL_API_KEY contains hidden characters (masked dots?). Copy the full key with Firecrawl's copy button "
             "and save the GitHub secret again.")
if not _key.startswith("fc-"):
    sys.exit("FIRECRAWL_API_KEY is missing or not a Firecrawl key (they start with fc-). "
             "Add it under GitHub > Settings > Secrets and variables > Actions.")
FC_HEADERS = {"Authorization": f"Bearer {_key}", "Content-Type": "application/json"}
MAX_DETAILS = int(os.environ.get("CAREER_MAX_DETAILS") or 60)
MIN_CREDITS = int(os.environ.get("CAREER_MIN_CREDITS") or 100)  # keep a buffer for manual use
SITES = json.loads((pathlib.Path(__file__).parent / "career_sites.json").read_text())["sites"]

INGEST = os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/api/ingest-jobs"
CRON = {"x-cron-secret": os.environ["CRON_SECRET"], "Content-Type": "application/json"}
AREA = re.compile(r"frankfurt|eschborn|offenbach|bad homburg|oberursel|neu-isenburg|dreieich|langen|kelsterbach|"
                  r"raunheim|r[üu]sselsheim|hanau|darmstadt|wiesbaden|mainz|bad vilbel|kronberg|hofheim|remote|hybrid", re.I)

LIST_SCHEMA = {
    "type": "object",
    "properties": {"jobs": {"type": "array", "items": {"type": "object", "properties": {
        "title": {"type": "string"}, "url": {"type": "string"}, "location": {"type": "string"},
        "posted": {"type": "string"}}, "required": ["title", "url"]}}},
    "required": ["jobs"],
}
LIST_PROMPT = ("List every job opening shown on this page with its title, the absolute URL of its detail page, "
               "its location and its posting date if shown. Ignore navigation links and teasers that are not job openings.")


def call(url, body=None, headers=None, timeout=180):
    req = urllib.request.Request(url, method="POST" if body is not None else "GET", headers=headers or {},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def scrape(url, formats, wait=3000):
    body = {"url": url, "formats": formats, "onlyMainContent": True, "waitFor": wait, "maxAge": 0}
    return call(f"{FC}/scrape", body, FC_HEADERS).get("data") or {}


def dashboard(body=None):
    return call(INGEST, body, CRON)


def main():
    try:
        credits = call(f"{FC}/team/credit-usage", headers=FC_HEADERS)["data"]["remainingCredits"]
        print(f"Firecrawl credits left: {credits}")
        if credits < MIN_CREDITS:
            print(f"Below {MIN_CREDITS}, skipping this week.")
            return
    except Exception as e:
        print(f"Credit check failed ({e!r}), continuing", file=sys.stderr)

    s = dashboard()["search"]
    exclude = [w.lower() for w in s.get("excludeTitleWords") or []]
    terms = [k.lower() for k in s.get("keywords") or []]

    jobs = {}
    for site in SITES:
        if site.get("skip"):
            continue
        try:
            data = scrape(site["url"], [{"type": "json", "schema": LIST_SCHEMA, "prompt": LIST_PROMPT}], wait=5000)
            found = (data.get("json") or {}).get("jobs") or []
        except Exception as e:
            print(f"{site['company']}: ERROR {e!r}", file=sys.stderr)
            continue
        kept = 0
        for j in found:
            url, title = (j.get("url") or "").strip(), (j.get("title") or "").strip()
            location = (j.get("location") or "").strip() or "Frankfurt am Main"
            if not url.startswith("http") or not title or url in jobs:
                continue
            if any(w in title.lower() for w in exclude) or not AREA.search(location):
                continue
            jobs[url] = {"source": "careersite", "source_id": url, "url": url, "title": title,
                         "company": site["company"], "location": location, "description": "",
                         "posted_at": j.get("posted") or None}
            kept += 1
        print(f"{site['company']}: {len(found)} listed, {kept} kept")

    if not jobs:
        print("No jobs found.")
        return
    # Ids are URLs, so check and send in small batches: long id lists overflow the database query URL (HTTP 500).
    urls, known = list(jobs), set()
    for i in range(0, len(urls), 20):
        known |= set(dashboard({"known": {"source": "careersite", "ids": urls[i:i + 20]}})["known"])
    new = [j for u, j in jobs.items() if u not in known]
    # Jobs matching her search terms get described first; the rest wait for a later week.
    new.sort(key=lambda j: not any(t in j["title"].lower() for t in terms))
    batch = []
    for j in new[:MAX_DETAILS]:
        try:
            j["description"] = (scrape(j["url"], ["markdown"]).get("markdown") or "")[:20000]
        except Exception as e:
            print(f"Description failed for {j['url']}: {e!r}", file=sys.stderr)
        if j["description"]:
            # posted dates from listings come in many formats; let the dashboard use the collect date
            j["posted_at"] = None
            batch.append(j)
    print(f"{len(jobs)} found, {len(new)} new, {len(batch)} described this week")
    for i in range(0, len(batch), 20):
        print(json.dumps(dashboard({"jobs": batch[i:i + 20]})))


if __name__ == "__main__":
    main()
