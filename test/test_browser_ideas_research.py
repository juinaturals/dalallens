"""Browser checks for the Ideas held-back list, Research history check, results-season tab and sharded dq paths.

Serve the site, then run:
   python3 -m http.server 8900 --directory public &
   python3 test/test_browser_ideas_research.py http://localhost:8900

Price history (/api/series and /api/nifty) comes from the Cloudflare worker, which fetches Yahoo. Those routes are
replaced here with deterministic synthetic prices, so the history gate runs in a real browser without network access.
Company files are read from the real public/dq folders."""
import json, math, re, sys
from datetime import date, timedelta
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8900"
fails = 0
def check(name, ok, detail=""):
    global fails
    fails += 0 if ok else 1
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else " " + str(detail)[:220]))

def synthetic(sym):
    """Weekday closes 2016 to 2026, seeded by the symbol, so each stock has its own path."""
    import datetime as dt
    state = [sum(ord(ch) * (i + 7) for i, ch in enumerate(sym)) % 9973 + 1]
    def rnd():
        state[0] = (state[0] * 16807) % 2147483647
        return state[0] / 2147483647
    drift = (rnd() - 0.45) * 0.0009
    t, c, v, px, d = [], [], [], 100.0, date(2016, 1, 4)
    while d <= date(2026, 12, 11):
        if d.weekday() < 5:
            px *= math.exp(drift + 0.017 * (rnd() - 0.5) * 2)
            t.append(int(dt.datetime(d.year, d.month, d.day, 10, tzinfo=dt.timezone.utc).timestamp()))
            c.append(round(px, 2)); v.append(100000 + int(rnd() * 50000))
        d += timedelta(days=1)
    return {"t": t, "c": c, "v": v}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    def mock_api(route):
        url = route.request.url
        if "/api/series/" in url:
            sym = url.split("/api/series/")[1].split("?")[0]
            from urllib.parse import unquote
            route.fulfill(status=200, content_type="application/json", body=json.dumps(synthetic(unquote(sym).upper())))
        elif url.endswith("/api/nifty"):
            s = synthetic("NIFTY")
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"t": s["t"], "c": s["c"]}))
        else:
            route.continue_()
    ctx.route("**/api/**", mock_api)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    pg.goto(base + "/"); pg.wait_for_timeout(2500)

    # 1. Sharded paths resolve, and the files they point to exist.
    paths = pg.evaluate("[DLDetails.path('ITC'), DLDetails.path('3MINDIA'), DLDetails.path('M&M')]")
    check("path rule matches folders", paths == ["/dq/I/ITC.bin", "/dq/0-9/3MINDIA.bin", "/dq/M/M_26M.bin"], paths)
    codes = pg.evaluate("Promise.all(['/dq/I/ITC.bin','/dq/M/M_26M.bin'].map(u=>fetch(u).then(r=>r.status)))")
    check("sharded company files load (HTTP 200)", codes == [200, 200], codes)

    # 2. Ideas: the history check labels blocked ideas, removes none, and keeps them out of "What to do now".
    pg.evaluate("go('Ideas')")
    try:
        pg.wait_for_function("document.body.innerText.includes('Buy zone now')", timeout=60000)
        check("Ideas screen loads", True)
    except Exception:
        check("Ideas screen loads", False, "no Buy zone heading")
    pg.wait_for_timeout(8000)
    body = pg.evaluate("document.body.innerText")
    check("old 'Held back' section is gone", "Held back by the history check" not in body)
    stats = pg.evaluate("""(()=>{
        const out={cards:0,blockedCards:0,labelled:0,heroBlocked:0};
        for(const c of document.querySelectorAll('.idc')){
          const b=c.querySelector('[data-s]'); if(!b) continue; out.cards++;
          const q=DLProof.peek(b.dataset.s);
          if(q&&q.ok&&q.verdict.verdict==='block'){ out.blockedCards++; if(/History check/.test(c.innerText)) out.labelled++; }
        }
        for(const e of document.querySelectorAll('.card.hero [data-s]')){
          const q=DLProof.peek(e.dataset.s);
          if(q&&q.ok&&q.verdict.verdict==='block') out.heroBlocked++;
        }
        return out;})()""")
    if stats["cards"] == 0:
        # Idea cards need the live market-trend data (/api/indices, /api/global), which this offline setup does not serve.
        print("SKIP idea card checks: no idea cards without live market-trend data; run this on the live site to test them")
    else:
        check("every blocked idea card carries a History check warning", stats["blockedCards"] == stats["labelled"], stats)
    check("'What to do now' never recommends a blocked stock", stats["heroBlocked"] == 0, stats)

    # 3. Research: history column fills with verdicts; 'Hide held back' removes blocked rows.
    pg.evaluate("go('Research')")
    check("Research has a History check column", "History check" in pg.evaluate("document.body.innerText"))
    try:
        pg.wait_for_function("[...document.querySelectorAll('table td')].some(td => /Supports buying|No red flags|Mixed|Does not support buying/.test(td.innerText))", timeout=90000)
        check("history column fills with verdicts", True)
    except Exception:
        check("history column fills with verdicts", False, "no verdict text appeared")
    pg.evaluate("rsSet('hist','hide')"); pg.wait_for_timeout(2000)
    blocked_rows = pg.evaluate("[...document.querySelectorAll('table tbody tr')].filter(tr => tr.innerText.includes('Does not support buying')).length")
    check("'Hide held back' leaves no blocked rows", blocked_rows == 0, blocked_rows)
    rows = pg.evaluate("document.querySelectorAll('table tbody tr').length")
    check("Research still lists stocks after filtering", rows > 0, rows)

    # 4. Results seasons card: price analysis runs in the browser, then the card reads the sharded ITC file.
    # The stock sheet itself also needs the worker's /api/deep (live data), so the card is rendered directly here.
    pg.evaluate("DLProof.get('ITC')")
    try:
        pg.wait_for_function("(()=>{const p=DLProof.peek('ITC');return !!(p&&p.ok)})()", timeout=200000)
        ready = True
    except Exception:
        ready = False
    check("ITC price analysis finished in the browser", ready)
    if ready:
        try:
            pg.wait_for_function("(()=>{const h=DLProof.resultsView('ITC',DLProof.peek('ITC'));return !/Loading/.test(h)})()", timeout=60000)
        except Exception:
            pass
        html = pg.evaluate("DLProof.resultsView('ITC', DLProof.peek('ITC'))")
        check("Results seasons card shows season numbers", re.search(r"Over \d+ results? seasons?", html) is not None and "Median" in html, html[:160])
        check("Results seasons card notes that the whole window is used", "whole window" in html)

    check("no page errors across Ideas, Research and stock page", not errs, errs[:3])
    b.close()

print("0 failure(s)" if not fails else f"{fails} failure(s)")
sys.exit(1 if fails else 0)
