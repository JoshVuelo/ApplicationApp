"""Test JobSpy on Frankfurt searches: counts jobs and descriptions per site."""
import time
from jobspy import scrape_jobs

TERMS = ["recruiter", "operations coordinator", "client services"]
for site in ["linkedin", "glassdoor", "indeed"]:
    for term in TERMS:
        t = time.time()
        try:
            df = scrape_jobs(
                site_name=[site], search_term=term, location="Frankfurt am Main, Germany",
                results_wanted=50, hours_old=720, country_indeed="germany",
                linkedin_fetch_description=True,
            )
            n = len(df)
            desc = int((df["description"].fillna("").str.len() > 200).sum()) if n else 0
            print(f"{site:9} | {term:22} | jobs {n:3} | with description {desc:3} | {time.time()-t:.0f}s")
            if n:
                print(df[["title", "company", "location"]].head(3).to_string(index=False))
        except Exception as e:
            print(f"{site:9} | {term:22} | ERROR {e!r}"[:400])
