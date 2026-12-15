"""Action consistency: the call shown for each holding must match the single source (the My Analysis engine).
Compares: the engine (build), dlMxAction, dlCall (Your portfolio calls) and the rebalance table on the Risk desk
(the table whose columns are Stock, Now, Target and Call). Prints the row it read, so a mismatch is easy to trace.
Needs a live site with live prices. Exit codes: 0 consistent, 1 a mismatch, 2 not verified.
Usage: python3 test/test_action_consistency.py https://your-site
"""
import json, os, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from live_guard import wait_for_app, stop_if_not_app, live_headers, launch, stop_not_verified

base = sys.argv[1].rstrip("/")
HOLD = [{"s": s, "q": 10, "a": 300, "d": "2025-01-15"} for s in ["ITC", "TCS", "INFY", "HDFCBANK", "RELIANCE"]]
MAP = {"REDUCE": "TRIM"}
mismatch, checked, risk_seen = [], [], {}

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers=live_headers())
    ctx.add_init_script("if(!sessionStorage.getItem('s')){localStorage.setItem('dl_holds', JSON.stringify(%s));sessionStorage.setItem('s','1')}" % json.dumps(HOLD))
    pg = ctx.new_page()
    pg.goto(base + "/"); stop_if_not_app(wait_for_app(pg))
    pg.evaluate("go('My Analysis')")
    priced = []
    for _ in range(60):
        priced = pg.evaluate("(()=>{try{return mxInternals.build().L.map(x=>({s:x.h.s,act:x.act}))}catch(e){return []}})()")
        if priced: break
        pg.wait_for_timeout(1000)
    if not priced:
        b.close(); stop_not_verified("no holdings were priced, so nothing was compared")
    for h in priced:
        s = h["s"]; engine = MAP.get(h["act"], h["act"])
        mx = pg.evaluate(f"(()=>{{const m=window.dlMxAction&&dlMxAction({json.dumps(s)});return m?(m.act==='REDUCE'?'TRIM':m.act):null}})()")
        call = pg.evaluate(f"(()=>{{const c=window.dlCall&&dlCall({json.dumps(s)});return c?c.act:null}})()")
        checked.append(s)
        for name, val in [("dlMxAction", mx), ("dlCall", call)]:
            if val is not None and val != engine:
                mismatch.append(f"{s}: {name} says {val}, engine says {engine}")
    pg.evaluate("go('Risk desk')"); pg.wait_for_timeout(3000)
    for h in priced:
        s = h["s"]; engine = MAP.get(h["act"], h["act"])
        res = pg.evaluate(f"""(()=>{{
          for(const t of document.querySelectorAll('table')){{
            const head=(t.querySelector('tr')||{{}}).innerText||'';
            if(!(/Stock/.test(head)&&/Now/.test(head)&&/Target/.test(head)&&/Call/.test(head))) continue;
            for(const tr of t.querySelectorAll('tr')){{
              const b=tr.querySelector('b');
              if(b&&b.innerText.trim()=={json.dumps(s)}){{
                const tds=tr.querySelectorAll('td');
                return {{cell: tds.length?tds[tds.length-1].innerText.trim():null, row: tr.innerText.trim(), head: head.trim()}};
              }}
            }}
          }}
          return null;}})()""")
        if res is None:
            risk_seen[s] = "not found in the rebalance table"
            continue
        risk_seen[s] = res["cell"]
        if res["cell"] is not None and not res["cell"].upper().startswith(engine):
            mismatch.append(f"{s}: Risk desk rebalance table shows '{res['cell']}' (row: {res['row']!r}), engine says {engine}")
    b.close()

print(f"checked {len(checked)} holdings: {', '.join(checked)}")
print("Risk desk rebalance table, Call column, per holding:")
for s, v in risk_seen.items():
    print(f"  {s}: {v}")
for m in mismatch:
    print("MISMATCH", m)
if mismatch:
    print("FAILED"); sys.exit(1)
if all(v == "not found in the rebalance table" for v in risk_seen.values()):
    stop_not_verified("the Risk desk rebalance table (Stock, Now, Target, Call) was not found, so the Call column was not compared")
print("All action cards agree with the single source."); sys.exit(0)
