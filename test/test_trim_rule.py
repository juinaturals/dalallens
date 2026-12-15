"""Trim rule: nothing under the ceiling is trimmed or sold; an oversized holding is trimmed.
Run against a running server (the same one used for the browser checks):
  python3 test/test_trim_rule.py http://localhost:PORT
"""
import json,sys
from playwright.sync_api import sync_playwright
base=sys.argv[1]
import os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from live_guard import wait_for_app, stop_if_not_app, stop_not_verified, live_headers
syms=[l.split(",")[0] for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","universe.csv")).read().strip().split("\n")[1:16]]
HOLD=[{"s":s,"q":10,"a":300,"d":"2025-01-15"} for s in syms]
HOLD.append({"s":"ITC","q":4000,"a":300,"d":"2024-03-01"})   # one deliberately oversized position
bad=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context(viewport={"width":390,"height":844},extra_http_headers=live_headers()).new_page(); errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.add_init_script("if(!sessionStorage.getItem('s')){localStorage.setItem('dl_holds', JSON.stringify(%s));sessionStorage.setItem('s','1')}" % json.dumps(HOLD))
    pg.goto(base+"/"); stop_if_not_app(wait_for_app(pg)); pg.evaluate("go('My Analysis')")
    for _ in range(90):
        n=pg.evaluate("(()=>{try{return mxInternals.build().L.length}catch(e){return 0}})()")
        if n>=16: break
        pg.wait_for_timeout(1000)
    pg.wait_for_timeout(1500)
    rows=pg.evaluate("""(()=>{const M=mxInternals.build();const t=M.L.reduce((a,x)=>a+x.h.q*x.s.price,0);return M.L.map(x=>({s:x.h.s,w:+(x.h.q*x.s.price/t*100).toFixed(2),act:x.act,q:x.q}))})()""")
    if not rows: stop_not_verified("no holdings were priced, so the trim rule had nothing to test")
    ceil=pg.evaluate("trimCeil()")
    print(f"ceiling {ceil}%")
    for r in rows: print(f"  {r['s']:12} weight {r['w']:6.2f}%  Today-rules action {r['act']:8} qty {r['q']}")
    pl=pg.evaluate("""(()=>{try{const P=ltPlan();if(!P)return null;const arr=Array.isArray(P)?P:(P.L||P.rows||P.items||Object.values(P).find(v=>Array.isArray(v))||[]);return arr.map(x=>({s:x.h?x.h.s:x.s&&x.s.symbol,w:+(x.w||0).toFixed(2),act:x.act,q:x.q}))}catch(e){return 'ERR '+e.message}})()""")
    if isinstance(pl,list):
        for r in pl:
            if r['w']<=ceil and r['act'] in ('TRIM','REDUCE','SELL','BOOK PROFIT'): bad.append(('plan',r))
        print("plan (ltPlan) actions:", [(r['s'],r['act']) for r in pl][:20])
    else: print("plan:", pl)
    for r in rows:
        if r['w']<=ceil and r['act'] in ('REDUCE','TRIM','SELL','BOOK PROFIT'): bad.append(('today',r))
    big=[r for r in rows if r['w']>ceil]
    print("oversized holding gets a trim:", [(r['s'],r['act']) for r in big])
    print("VIOLATIONS (trim/sell under the ceiling):", bad or "none")
    assert not bad, bad
    assert any(r["act"] in ("REDUCE","TRIM") for r in big), "the oversized holding was not trimmed"
    print("page errors:", errs or "none"); b.close()
