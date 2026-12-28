"""Daily holding-call record. Opens the real app with your synced data, lets it make its calls, saves any change
to your sync record and sends the change to Telegram. Runs even when you never open the app.

Needs: SITE_URL, DL_SYNC_CODE. Optional: CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET, LIVE_CHECK_TOKEN, TG_TOKEN, TG_CHAT.
The log never prints symbols, prices or the sync code, because Actions logs can be public.
"""
import json, mimetypes, os, subprocess, sys, time, urllib.error, urllib.request
from urllib.parse import unquote, urlsplit
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "test"))
from live_guard import live_headers  # the same access headers the live check uses

REC = "dl_callrec"


def fail(msg):
    print("FAILED: " + msg)
    sys.exit(1)


def http(url, headers=None, data=None, method="GET"):
    req = urllib.request.Request(url, data=data, method=method, headers={"user-agent": "dalallens-record", **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode()


def get_blob(url):
    try:
        blob = json.loads(http(url, live_headers()))
        return blob if isinstance(blob.get("keys"), dict) else {"keys": {}}
    except Exception as e:  # never print e: it can carry the address with the code
        status = getattr(e, "code", None)   # the number alone is safe to print
        hint = {401: "The site did not accept the code: DL_SYNC_CODE must match in GitHub and Cloudflare, OWNER_PHONE must be set, and the latest worker.js deployed.",
                403: "Blocked before reaching the app: check Cloudflare Access or bot protection.",
                404: "Check that SITE_URL is only the site address, with nothing after it."}.get(status, "Check SITE_URL, the code and the Access secrets.")
        if status == 401:
            try:
                hint = json.loads(e.read().decode()).get("why") or "The live worker.js is an older version: upload the new one and redeploy."
            except Exception:
                pass
        fail("could not read the sync data (%s %s). %s" % (type(e).__name__, status or "", hint))


def build_pages():
    """Builds the site from this checkout, the same way a deployment does."""
    root = Path(__file__).resolve().parent.parent
    if subprocess.run(["node", "scripts/build.mjs"], cwd=root, stdout=subprocess.DEVNULL).returncode:
        fail("could not build the site from the repository")
    return (root / "dist").resolve()


def serve(route, pages, extra):
    """Cloudflare challenges automated page loads, so pages and data files come from this checkout.
    Only /api/ calls go to the live site, which already answers them for this job."""
    req = route.request
    path = urlsplit(req.url).path
    if path.startswith("/api/"):
        headers = {"user-agent": "dalallens-record", **extra}
        if req.headers.get("content-type"):
            headers["content-type"] = req.headers["content-type"]
        try:
            with urllib.request.urlopen(urllib.request.Request(req.url, data=req.post_data_buffer, method=req.method, headers=headers), timeout=30) as r:
                return route.fulfill(status=r.status, body=r.read(), content_type=r.headers.get("content-type", "application/json"))
        except urllib.error.HTTPError as e:
            return route.fulfill(status=e.code, body=e.read(), content_type="application/json")
        except Exception:
            return route.abort()
    f = (pages / (unquote(path).lstrip("/") or "index.html")).resolve()
    if pages not in f.parents or not f.is_file():
        return route.fulfill(status=404, body="")
    route.fulfill(status=200, body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")


def rows_of(blob):
    try:
        return json.loads(blob["keys"][REC]["v"])
    except Exception:
        return []


def changes(before, after):
    """New rows with the call each one replaced. Imported journal rows are not news."""
    seen = {(r["d"], r["s"], r["a"]) for r in before}
    last = {r["s"]: r["a"] for r in before}
    return [(last.get(r["s"]), r) for r in after if (r["d"], r["s"], r["a"]) not in seen and r.get("src") != "j"]


def message(new):
    first = [r for prev, r in new if prev is None]
    moved = [(prev, r) for prev, r in new if prev is not None]
    lines = ["%s: %s → %s at ₹%s. %s" % (r["s"], prev, r["a"], r["p"], r.get("w", "")) for prev, r in moved]
    if first:
        lines.append("%d holding(s) recorded for the first time." % len(first))
    return ("DalalLens holding calls\n\n" + "\n\n".join(lines))[:3900]


def main():
    from playwright.sync_api import sync_playwright

    site = os.environ.get("SITE_URL", "").strip().rstrip("/")
    code = os.environ.get("DL_SYNC_CODE", "").strip().lower()
    if not site or not code:
        fail("SITE_URL and DL_SYNC_CODE are needed")
    url = site + "/api/sync?c=" + code
    start = get_blob(url)
    seed = {k: o["v"] for k, o in start["keys"].items() if k.startswith("dl_") and not k.startswith("dl_sync")}
    if "dl_holds" not in seed:
        fail("no holdings in the sync data. Open the app, turn on sync in Backup and restore, and wait a minute.")

    pages = build_pages()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block").new_page()
        extra = live_headers()  # sent only to our own site, never to a third-party script host
        page.route(site + "/**", lambda route: serve(route, pages, extra))
        # No sync code is set in this browser, so the app cannot overwrite your synced data.
        page.add_init_script("(()=>{const d=%s;for(const k in d)if(localStorage.getItem(k)==null)localStorage.setItem(k,d[k])})()" % json.dumps(seed))
        # Kept for the error report. Only file names, error types and line numbers: never symbols or prices.
        bad, errors = [], []
        def path_of(u):
            return u.split("?")[0].replace(site, "")
        page.on("response", lambda r: r.status >= 400 and path_of(r.url).endswith((".js", "/api/auth/me")) and bad.append("%d %s" % (r.status, path_of(r.url))))
        page.on("requestfailed", lambda r: path_of(r.url).endswith(".js") and bad.append("no answer %s" % path_of(r.url)))
        page.on("pageerror", lambda e: errors.append("%s at %s" % (e.name, ((e.stack or "").split("\n")[1:2] or ["?"])[0].split("/")[-1])))
        answer = page.goto(site + "/", timeout=90000, wait_until="domcontentloaded")
        try:
            page.wait_for_function("window.dlCallScore && window.DLSync", timeout=90000)
        except Exception:
            have = page.evaluate("({score: !!window.dlCallScore, sync: !!window.DLSync, app: typeof go === 'function', ready: document.readyState})")
            print("Page status: %s. Title: %s" % (answer.status if answer else "none", page.title()[:80]))
            print("Loaded: %s" % have)
            print("Files that failed: %s" % (", ".join(bad[:8]) or "none"))
            print("Script errors: %s" % (", ".join(errors[:5]) or "none"))
            fail("the site page did not become ready in 90 seconds. See the four lines above.")
        page.evaluate("go('Portfolio')")
        state, deadline = {"reason": "not started"}, time.time() + 420
        while time.time() < deadline:
            state = page.evaluate("dlCallScore.tick()")
            if state.get("ok"):
                break
            page.wait_for_timeout(5000)
        if not state.get("ok"):
            fail("the app did not produce calls: " + str(state.get("reason")))
        page.wait_for_timeout(int(os.environ.get("SETTLE_MS", "30000")))  # let the last checks load, then take the final call
        state = page.evaluate("dlCallScore.tick()")
        mine = page.evaluate("localStorage.getItem('%s')||'[]'" % REC)

        latest = get_blob(url)  # read again: you may have used the app while this ran
        before = rows_of(latest)
        merged = page.evaluate("([a,b])=>DLSync.mergeRec(a,b)", [json.dumps(before), mine])
        after = json.loads(merged)
        browser.close()

    print("Holdings with a call: %d. Without: %d." % (state.get("calls", 0), state.get("missing", 0)))
    if after == before:
        print("No call changed.")
        return
    now = int(time.time() * 1000)
    latest["keys"][REC] = {"v": merged, "t": now}
    latest["t"] = now
    try:
        http(url, live_headers(), json.dumps(latest).encode(), "PUT")
    except Exception as e:
        fail("could not save the record (%s)" % type(e).__name__)
    new = changes(before, after)
    print("Saved %d new row(s)." % len(new))

    token, chat = os.environ.get("TG_TOKEN"), os.environ.get("TG_CHAT")
    if new and token and chat:
        api = os.environ.get("TG_API", "https://api.telegram.org")
        try:
            http(api + "/bot" + token + "/sendMessage", {"content-type": "application/json"},
                 json.dumps({"chat_id": chat, "text": message(new)}).encode(), "POST")
            print("Telegram sent.")
        except Exception as e:
            fail("record saved, but Telegram did not accept the message (%s)" % type(e).__name__)


if __name__ == "__main__":
    main()
