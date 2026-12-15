"""Guard tests: a challenge page, an app page and a plain page must give three different answers. Offline."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
from live_guard import state

LOGIN = "<html><head><title>Sign in · Cloudflare Access</title></head><body><p>Log in to dalallens - Cloudflare Workers</p></body></html>"
CHALLENGE = "<html><body><h1>dalallens.example</h1><p>Performing security verification</p><p>Ray ID: abc123</p></body></html>"
APP = "<html><body><div id='upd'>Data last updated</div><script>function go(){}</script></body></html>"
PLAIN = "<html><body><p>Hello</p></body></html>"
fails = 0
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    for html, want in [(LOGIN, "login"), (CHALLENGE, "challenge"), (APP, "app"), (PLAIN, "no-app")]:
        pg.set_content(html); got = state(pg)
        ok = got == want; fails += 0 if ok else 1
        print(("PASS " if ok else "FAIL ") + f"{want} page is recognised as {want} (got {got})")
    b.close()
print("0 failure(s)" if not fails else f"{fails} failure(s)")
sys.exit(1 if fails else 0)
