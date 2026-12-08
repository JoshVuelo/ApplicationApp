"""Daily collector for free job boards that need no paid scraper:

- englishjobs.de: English-speaking jobs in Frankfurt (markdown listing, ~16 jobs per page).
- Europe Language Jobs: multilingual jobs; new ids come from the jobs sitemap, then each page
  is fetched and kept only if it is in the Frankfurt area or remote in Germany.
- USAJOBS: US government jobs in Wiesbaden and Frankfurt (US Army garrison, consulate).
  Needs the free API key from developer.usajobs.gov as GitHub secrets USAJOBS_API_KEY and
  USAJOBS_EMAIL (the email used to register). Skipped when not set.

Env: SUPABASE_URL, CRON_SECRET, optional USAJOBS_API_KEY, USAJOBS_EMAIL.
Every board is wrapped in try/except so one broken site doesn't stop the others.
"""
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request

INGEST = os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/api/ingest-jobs"
CRON = {"x-cron-secret": os.environ["CRON_SECRET"], "Content-Type": "application/json"}
UA = {"User-Agent": "Mozilla/5.0 (job-search-dashboard; personal use)", "Accept-Language": "en"}
AREA = re.compile(r"frankfurt|offenbach|eschborn|bad homburg|oberursel|neu-isenburg|dreieich|langen|bad vilbel|"
                  r"kronberg|k[öo]nigstein|hanau|darmstadt|wiesbaden|mainz|r[üu]sselsheim|sulzbach|kelsterbach|"
                  r"hofheim|friedrichsdorf|maintal|rhein-main|hessen|hesse", re.I)

EJ_PAGES = int(os.environ.get("ENGLISHJOBS_PAGES") or 20)
ELJ_MAX_PAGES = int(os.environ.get("ELJ_MAX_PAGES") or 150)


def get(url, headers=None, timeout=60):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def dashboard(body):
    req = urllib.request.Request(INGEST, method="POST", headers=CRON, data=json.dumps(body).encode())
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def known(source, ids):
    return set(dashboard({"known": {"source": source, "ids": list(ids)}})["known"]) if ids else set()


def strip_html(s):
    s = re.sub(r"<\s*(br|/p|/li|/h\d|/div)\s*/?>", "\n", s or "", flags=re.I)
    s = re.sub(r"<li[^>]*>", "• ", s, flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    return re.sub(r"\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", s)).strip()


def send(source, jobs):
    if not jobs:
        print(f"{source}: nothing to send")
        return
    print(f"{source}: sending {len(jobs)} ->", json.dumps(dashboard({"jobs": jobs})))


# --- englishjobs.de -------------------------------------------------------------------------
def englishjobs():
    base = "https://englishjobs.de/in/frankfurt-am-main"
    jobs, seen = [], set()
    for page in range(1, EJ_PAGES + 1):
        md = get(f"{base}?format=markdown" + (f"&page={page}" if page > 1 else ""))
        if page == 1:
            print("englishjobs:", (re.search(r"^# .*$", md, re.M) or [""])[0])
        # Each entry starts with a linked heading: [### Title](/clickout/<id>?...), details follow until the next one.
        heads = list(re.finditer(r"\[#{2,4}\s*(.+?)\]\((/clickout/[^)\s]+)\)", md))
        blocks = [(h, md[h.end():(heads[i + 1].start() if i + 1 < len(heads) else len(md))]) for i, h in enumerate(heads)]
        added = 0
        for m, b in blocks:
            title, link = m.group(1).strip(), urllib.parse.urljoin("https://englishjobs.de", html.unescape(m.group(2)))
            jid = (re.search(r"/clickout/([0-9a-f]+)", link) or re.search(r"([^/?#]+)(?:[?#]|$)", link)).group(1)
            if jid in seen:
                continue
            seen.add(jid)
            lines = [l.strip() for l in b.splitlines()]
            bullets = [re.sub(r"^[-*]\s+", "", l) for l in lines if re.match(r"^[-*]\s+", l)]
            bullets = [re.sub(r"!\[.*?\]\(.*?\)", "", x).strip() for x in bullets]
            bullets = [x for x in bullets if x]
            text = " ".join(l for l in lines if l and not re.match(r"^[-*]\s+|^!\[|^#|report", l, re.I))
            company = bullets[0] if bullets else ""
            loc = bullets[1] if len(bullets) > 1 else ""
            if not AREA.search(loc):  # listing is already Frankfurt; districts like "Innenstadt" need the city
                loc = f"{loc}, Frankfurt am Main".strip(", ")
            jobs.append({"source": "englishjobs", "source_id": jid, "url": link, "title": title, "company": company,
                         "location": loc, "description": "\n".join(bullets[2:] + [text]).strip(), "posted_at": None})
            added += 1
        if page == 1 and blocks and not jobs[0]["company"]:
            print("englishjobs: company not found; first entry raw:\n" + blocks[0][1][:500])
        if page == 1 and not added:
            print("englishjobs: no entries parsed; first 600 chars:\n" + md[:600])
        if not added:
            break
    print(f"englishjobs: {len(jobs)} jobs from {page} page(s)")
    send("englishjobs", jobs)


# --- Europe Language Jobs -------------------------------------------------------------------
def jsonld_posting(page):
    for raw in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
        try:
            data = json.loads(raw.strip())
        except Exception:
            continue
        for d in data if isinstance(data, list) else data.get("@graph", [data]):
            if isinstance(d, dict) and d.get("@type") == "JobPosting":
                return d
    return None


def elj():
    xml = get("https://www.europelanguagejobs.com/sitemap-jobs.xml")
    urls = re.findall(r"<loc>\s*(https://www\.europelanguagejobs\.com/jobs/[^<\s]+)\s*</loc>", xml)
    ids = {u: u.rstrip("/").rsplit("-", 1)[-1] for u in urls}
    newest = sorted(urls, key=lambda u: int(ids[u]) if ids[u].isdigit() else 0, reverse=True)[:600]
    have = known("europelanguagejobs", [ids[u] for u in newest])
    todo = [u for u in newest if ids[u] not in have][:ELJ_MAX_PAGES]
    print(f"europelanguagejobs: {len(urls)} in sitemap, {len(todo)} new to check")
    jobs, no_ld = [], 0
    for u in todo:
        try:
            page = get(u)
        except Exception as e:
            print(f"europelanguagejobs: {u}: {e!r}", file=sys.stderr)
            continue
        if "isn't available anymore" in page:
            continue
        p = jsonld_posting(page)
        if p:
            locs = p.get("jobLocation") or []
            locs = locs if isinstance(locs, list) else [locs]
            loc = ", ".join(filter(None, [((l or {}).get("address") or {}).get(k) if isinstance((l or {}).get("address"), dict) else None
                                           for l in locs for k in ("addressLocality", "addressCountry")]))
            remote = str(p.get("jobLocationType", "")).upper() == "TELECOMMUTE"
            title = p.get("title") or ""
            company = ((p.get("hiringOrganization") or {}).get("name")) if isinstance(p.get("hiringOrganization"), dict) else ""
            desc = strip_html(p.get("description") or "")
            posted = p.get("datePosted")
        else:
            no_ld += 1
            title = strip_html((re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S) or [None, ""])[1])
            text = strip_html(re.sub(r"<(script|style)[^>]*>.*?</\1>", "", page, flags=re.S | re.I))
            m = re.search(r"(?:Location|Ort)\s*:?\s*\n?\s*([^\n]{2,80})", text)
            loc, remote, company, desc, posted = (m.group(1) if m else ""), False, "", text[:8000], None
        if remote and not AREA.search(loc):
            if not re.search(r"germany|deutschland", loc, re.I):
                continue
            loc = f"{loc} (Remote, Germany)"
        if not AREA.search(loc) and "Remote, Germany" not in loc:
            continue
        jobs.append({"source": "europelanguagejobs", "source_id": ids[u], "url": u, "title": title, "company": company or "",
                     "location": loc, "description": desc, "posted_at": posted})
    if no_ld:
        print(f"europelanguagejobs: {no_ld} pages without JSON-LD (parsed from HTML)")
    print(f"europelanguagejobs: {len(jobs)} in Frankfurt area or remote Germany")
    send("europelanguagejobs", jobs)


# --- USAJOBS --------------------------------------------------------------------------------
def usajobs():
    key, email = os.environ.get("USAJOBS_API_KEY"), os.environ.get("USAJOBS_EMAIL")
    if not key or not email:
        print("usajobs: USAJOBS_API_KEY / USAJOBS_EMAIL not set; skipping (free key: developer.usajobs.gov)")
        return
    hdr = {"Host": "data.usajobs.gov", "User-Agent": email, "Authorization-Key": key}
    jobs, seen = [], set()
    for place in ("Wiesbaden, Germany", "Frankfurt, Germany", "Germany"):
        q = urllib.parse.urlencode({"LocationName": place, "ResultsPerPage": 250})
        data = json.loads(get(f"https://data.usajobs.gov/api/search?{q}", hdr))
        items = (data.get("SearchResult") or {}).get("SearchResultItems") or []
        print(f"usajobs {place!r}: {len(items)} jobs")
        for it in items:
            d = it.get("MatchedObjectDescriptor") or {}
            jid = str(d.get("PositionID") or it.get("MatchedObjectId") or "")
            loc = d.get("PositionLocationDisplay") or ""
            if not jid or jid in seen:
                continue
            if not AREA.search(loc):
                if place == "Germany":
                    continue
                loc = f"{loc} ({place})"  # e.g. "Multiple Locations" from a Wiesbaden/Frankfurt search
            seen.add(jid)
            det = ((d.get("UserArea") or {}).get("Details") or {})
            who = (det.get("WhoMayApply") or {}).get("Name") or ""
            pay = "; ".join(f"{r.get('MinimumRange')}-{r.get('MaximumRange')} {r.get('RateIntervalCode', '')}"
                            for r in d.get("PositionRemuneration") or [])
            desc = "\n\n".join(filter(None, [
                f"ELIGIBILITY CHECK - who may apply: {who}" if who else "",
                f"Pay: {pay}" if pay else "",
                det.get("JobSummary") or "", d.get("QualificationSummary") or "",
                "Duties: " + " ".join(det.get("MajorDuties") or []) if det.get("MajorDuties") else "",
            ]))
            jobs.append({"source": "usajobs", "source_id": jid, "url": d.get("PositionURI") or "",
                         "title": d.get("PositionTitle") or "", "company": d.get("OrganizationName") or "US Government",
                         "location": loc, "description": desc, "posted_at": d.get("PublicationStartDate")})
    send("usajobs", jobs)


def main():
    failed = 0
    for fn in (englishjobs, usajobs):  # elj(): pages lack structured location; covered weekly in career_sites.json
        try:
            fn()
        except Exception as e:
            failed += 1
            print(f"{fn.__name__}: ERROR {e!r}", file=sys.stderr)
    if failed == 2:
        sys.exit(1)


if __name__ == "__main__":
    main()
