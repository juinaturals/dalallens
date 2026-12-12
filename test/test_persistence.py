import sys,json
from playwright.sync_api import sync_playwright
base=sys.argv[1]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":390,"height":844}); pg=ctx.new_page(); errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.goto(base+"/"); pg.wait_for_timeout(2500)
    pg.evaluate("go('Portfolio')"); pg.wait_for_timeout(800)
    pg.fill("#hs","TCS"); pg.fill("#hq","5"); pg.fill("#ha","3900"); pg.locator("button", has_text="Add").first.click(); pg.wait_for_timeout(1200)
    print("after add  H:", pg.evaluate("JSON.stringify(H)"))
    print("after add  stored dl_holds:", pg.evaluate("localStorage.getItem('dl_holds')"))
    pg.reload(); pg.wait_for_timeout(2500)
    print("after reload stored:", pg.evaluate("localStorage.getItem('dl_holds')"))
    print("after reload H:", pg.evaluate("JSON.stringify(H)"))
    print("errors:", errs or "none"); b.close()
