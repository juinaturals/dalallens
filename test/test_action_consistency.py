"""Action consistency: for each holding, the call shown in the Risk desk rebalance table must equal the engine's call
(My Analysis build) and the two other sources (dlMxAction, dlCall), read at the same moment.
The test waits until every holding is fully priced (no holding still loading), so it never compares a partial snapshot.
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
ENGINE_READ = "(()=>{try{const B=mxInternals.build();return {pending:B.pending,L:B.L.map(x=>({s:x.h.s,act:x.act,w:+x.w.toFixed(2)}))}}catch(e){return null}})()"

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers=live_headers())
    ctx.add_init_script("if(!sessionStorage.getItem('s')){localStorage.setItem('dl_holds', JSON.stringify(%s));sessionStorage.setItem('s','1')}" % json.dumps(HOLD))
    pg = ctx.new_page()
    pg.goto(base + "/"); stop_if_not_app(wait_for_app(pg))
    pg.evaluate("go('My Analysis')")

    # Wait until every holding is priced and nothing is still loading (up to 3 minutes).
    ready = None
    for _ in range(90):
        r = pg.evaluate(ENGINE_READ)
        if r and r["L"] and r["pending"] == 0:
            ready = r; break
        pg.wait_for_timeout(2000)
    if not ready:
        b.close(); stop_not_verified("the holdings never finished loading (still pending after 3 minutes), so nothing was compared")

    checked = [x["s"] for x in ready["L"]]
    pg.evaluate("go('Risk desk')"); pg.wait_for_timeout(3000)
    # Read every source at the same moment, after the Risk desk has rendered.
    now = pg.evaluate(ENGINE_READ)
    mismatch, lines = [], []
    for x in now["L"]:
        s = x["s"]
        engine = MAP.get(x["act"], x["act"])
        mx = pg.evaluate(f"(()=>{{const m=window.dlMxAction&&dlMxAction({json.dumps(s)});return m?(m.act==='REDUCE'?'TRIM':m.act):null}})()")
        call = pg.evaluate(f"(()=>{{const c=window.dlCall&&dlCall({json.dumps(s)});return c?c.act:null}})()")
        table = pg.evaluate(f"""(()=>{{
          for(const t of document.querySelectorAll('table')){{
            const head=(t.querySelector('tr')||{{}}).innerText||'';
            if(!(/Stock/.test(head)&&/Now/.test(head)&&/Target/.test(head)&&/Call/.test(head))) continue;
            for(const tr of t.querySelectorAll('tr')){{
              const b=tr.querySelector('b');
              if(b&&b.innerText.trim()=={json.dumps(s)}){{
                const tds=tr.querySelectorAll('td'); return tds.length?tds[tds.length-1].innerText.trim():null;
              }}
            }}
          }}
          return null;}})()""")
        lines.append(f"  {s}: weight {x['w']}%  engine {engine}  dlMxAction {mx}  dlCall {call}  Risk desk {table}")
        for name, val in [("dlMxAction", mx), ("dlCall", call)]:
            if val is not None and val != engine:
                mismatch.append(f"{s}: {name} says {val}, engine says {engine}")
        if table is not None and not table.upper().startswith(engine):
            mismatch.append(f"{s}: Risk desk shows '{table}', engine says {engine}")
    b.close()

print(f"checked {len(checked)} holdings: {', '.join(checked)}, all read at the same moment:")
for l in lines: print(l)
for m in mismatch: print("MISMATCH", m)
if mismatch:
    print("FAILED"); sys.exit(1)
print("All action cards agree with the single source."); sys.exit(0)
