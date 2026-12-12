"""Regression checks for bugs fixed in v69. Run with a local server:
   node harness.mjs <project> 8900   (see test/README in the project notes), then:
   python3 test/test_regressions.py http://localhost:8900
Checks: holdings survive reload, corrupt saved data does not stop the portal, and the buy plan uses one stop."""
import json, re, sys
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8900"
fails = 0
def check(name, ok, detail=""):
    global fails
    fails += 0 if ok else 1
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else " " + detail))
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. holdings added through the form are saved and survive a reload
    pg = b.new_page(viewport={"width": 390, "height": 844}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(base + "/"); pg.wait_for_timeout(2500)
    pg.evaluate("go('Portfolio')"); pg.wait_for_timeout(600)
    pg.fill("#hs", "TCS"); pg.fill("#hq", "5"); pg.fill("#ha", "3900")
    pg.locator("button", has_text="Add").first.click(); pg.wait_for_timeout(1000)
    check("holding saved to storage", pg.evaluate("(JSON.parse(localStorage.getItem('dl_holds'))||[]).some(h=>h.s==='TCS')"))
    pg.reload(); pg.wait_for_timeout(2500)
    check("holding survives reload", pg.evaluate("H.some(h=>h.s==='TCS')"))
    check("no page errors", not errs, str(errs[:2]))
    pg.close()
    # 2. corrupt saved data must not stop the portal from starting
    ctx = b.new_context(); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('dl_holds','\"oops\"');localStorage.setItem('dl_watch','{\"x\":1}')")
    pg.goto(base + "/"); pg.wait_for_timeout(2500)
    check("portal starts with corrupt saved holdings", pg.evaluate("typeof $ === 'function'") and not errs, str(errs[:2]))
    pg.close(); ctx.close()
    # 3. buy plan and analysis use the same stop; no separate position size card
    ctx = b.new_context(viewport={"width": 390, "height": 844}); pg = ctx.new_page()
    pg.add_init_script("localStorage.setItem('dl_holds', JSON.stringify([{s:'RELIANCE',q:15,a:1200,d:'2025-01-01'}]))")
    pg.goto(base + "/"); pg.wait_for_timeout(2500)
    pg.evaluate("openStock('RELIANCE')"); pg.wait_for_timeout(6000)
    t = pg.evaluate("document.getElementById('sp').innerText")
    cancel = re.findall(r"Cancel the plan if it closes below (₹[\d,\.]+)", t)
    check("buy plan states a cancel level", len(cancel) == 1, str(cancel))
    check("no separate 'Position size:' card", "Position size:" not in t)
    b.close()
print(f"\n{fails} failure(s)")
sys.exit(1 if fails else 0)
