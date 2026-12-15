"""Action consistency: every card that shows a holding's call must show the same call as the single source.
Sources compared: My Analysis engine (build), dlMxAction, dlCall (Your portfolio calls), and the Risk desk rebalance table.
Needs a live site with live prices. Exit codes: 0 all consistent, 1 a mismatch, 2 not verified (no priced holdings).
Usage: python3 test/test_action_consistency.py https://your-site
"""
import json, sys
from playwright.sync_api import sync_playwright
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from live_guard import wait_for_app, stop_if_not_app, live_headers, launch

base = sys.argv[1].rstrip("/")
HOLD = [{"s": s, "q": 10, "a": 300, "d": "2025-01-15"} for s in ["ITC", "TCS", "INFY", "HDFCBANK", "RELIANCE"]]
MAP = {"REDUCE": "TRIM"}
mismatch, checked = [], []
with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers=live_headers())
    pg = ctx.new_page()
    pg.add_init_script("if(!sessionStorage.getItem('s')){localStorage.setItem('dl_holds', JSON.stringify(%s));sessionStorage.setItem('s','1')}" % json.dumps(HOLD))
    pg.goto(base + "/"); stop_if_not_app(wait_for_app(pg))
    pg.evaluate("go('My Analysis')")
    priced = []
    for _ in range(60):
        priced = pg.evaluate("(()=>{try{return mxInternals.build().L.map(x=>({s:x.h.s,act:x.act,q:x.q||0}))}catch(e){return []}})()")
        if priced: break
        pg.wait_for_timeout(1000)
    for h in priced:
        s = h["s"]
        engine = MAP.get(h["act"], h["act"])
        mx = pg.evaluate(f"(()=>{{const m=window.dlMxAction&&dlMxAction({json.dumps(s)});return m?(m.act==='REDUCE'?'TRIM':m.act):null}})()")
        call = pg.evaluate(f"(()=>{{const c=window.dlCall&&dlCall({json.dumps(s)});return c?c.act:null}})()")
        checked.append(s)
        for name, val in [("dlMxAction", mx), ("dlCall", call)]:
            if val is not None and val != engine:
                mismatch.append(f"{s}: {name} says {val}, engine says {engine}")
    pg.evaluate("go('Risk desk')"); pg.wait_for_timeout(3000)
    for h in priced:
        s = h["s"]; engine = MAP.get(h["act"], h["act"])
        cell = pg.evaluate(f"""(()=>{{for(const t of document.querySelectorAll('table')){{
            const head=(t.querySelector('tr')||{{}}).innerText||''; if(!/Call/.test(head)) continue;
            for(const tr of t.querySelectorAll('tr')){{const b=tr.querySelector('b');
              if(b&&b.innerText.trim()=={json.dumps(s)}){{const tds=tr.querySelectorAll('td');return tds.length?tds[tds.length-1].innerText.trim():null}}}}}}return null}})()""")
        if cell is not None and not cell.upper().startswith(engine):
            mismatch.append(f"{s}: Risk desk shows '{cell}', engine says {engine}")
    b.close()

print(f"checked {len(checked)} holdings: {', '.join(checked) or 'none'}")
for m in mismatch: print("MISMATCH", m)
if mismatch: print("FAILED"); sys.exit(1)
if not checked: print("NOT VERIFIED: no holdings were priced, so nothing was compared"); sys.exit(2)
print("All action cards agree with the single source."); sys.exit(0)
