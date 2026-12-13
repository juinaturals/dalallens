import sys,json
from playwright.sync_api import sync_playwright
base=sys.argv[1]
HOLD=[{"s":"TCS","q":10,"a":900,"d":"2025-01-15"},{"s":"ITC","q":100,"a":300,"d":"2023-03-01"},{"s":"RELIANCE","q":15,"a":1200,"d":""},{"s":"LT","q":20,"a":3933,"d":""},{"s":"ICICIBANK","q":46,"a":1310,"d":""},{"s":"HDFCBANK","q":80,"a":760,"d":""},{"s":"DRREDDY","q":17,"a":1227,"d":""}]
MX={"TOP UP":"Add","REDUCE":"Trim","EXIT":"Exit or reduce","REVIEW":"Review","HOLD":"Hold"}
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":390,"height":844}); pg=ctx.new_page(); errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.add_init_script("if(!sessionStorage.getItem('seed')){localStorage.setItem('dl_holds', JSON.stringify(%s));sessionStorage.setItem('seed','1')}" % json.dumps(HOLD))
    pg.goto(base+"/"); pg.wait_for_timeout(3000); pg.evaluate("go('My Analysis')"); pg.wait_for_timeout(3000)
    truth=pg.evaluate("(()=>{const M=mxInternals.build();return M.L.map(x=>[x.h.s,x.act,x.q])})()")
    res=pg.evaluate("""(()=>{const out={};
      const rc=document.getElementById('researchcard');
      if(rc){for(const tr of rc.querySelectorAll('table tr')){const t=tr.innerText.replace(/\\n/g,' | ');const sym=(tr.querySelector('td b')||{}).innerText;if(sym)out[sym]=out[sym]||{};if(sym)out[sym].research=t}}
      const tt=[...document.querySelectorAll('#testsec table tr')];
      for(const tr of tt){const sym=(tr.querySelector('td b')||{}).innerText;if(sym)out[sym]=out[sym]||{};if(sym)out[sym].positions=tr.innerText.replace(/\\n/g,' | ')}
      return out})()""")
    fails=0
    for sym,act,q in truth:
        want=MX.get(act,act)
        r=res.get(sym,{})
        rt=r.get('research',''); pt=r.get('positions','')
        ok_r = want.lower() in rt.lower() if rt else False
        ptl=pt.lower(); ok_p = ('hold' in ptl) if act=='HOLD' else (act.lower() in ptl)
        if not (ok_r and ok_p):
            fails+=1
        print(("PASS " if ok_r and ok_p else "FAIL ")+f"{sym:10} engine={act:9} research_ok={ok_r} positions_ok={ok_p}")
    print("mismatches:",fails,"| page errors:",errs or "none"); b.close()
