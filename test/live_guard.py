"""Shared guard for live checks. It tells apart these cases, so a blocked page can never count as a pass or a fail:
  "app"       the DalalLens app loaded and can be tested
  "login"     Cloudflare Access asked for a login (the address is protected)
  "challenge" a bot-protection page answered (for example Cloudflare's "security verification")
  "no-app"    the address answered, but the app did not load
Anything other than "app" is reported as NOT VERIFIED and exits with code 2.

Credentials come from environment variables, which the Live check workflow fills from GitHub secrets:
  CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET  Cloudflare Access service token (for Access-protected addresses)
  LIVE_CHECK_TOKEN                              value of a WAF rule that skips bot challenges for this header
"""
import os, sys

LOGIN_MARKERS = ["cloudflare access", "cloudflareaccess.com", "log in to"]
CHALLENGE_MARKERS = ["performing security verification", "just a moment", "verify you are not a bot", "ray id"]
NOT_VERIFIED = 2


def live_headers():
    """Headers sent with every request of the live checks. Empty secrets are skipped."""
    h = {}
    if os.environ.get("CF_ACCESS_CLIENT_ID") and os.environ.get("CF_ACCESS_CLIENT_SECRET"):
        h["CF-Access-Client-Id"] = os.environ["CF_ACCESS_CLIENT_ID"]
        h["CF-Access-Client-Secret"] = os.environ["CF_ACCESS_CLIENT_SECRET"]
    if os.environ.get("LIVE_CHECK_TOKEN"):
        h["X-Live-Check"] = os.environ["LIVE_CHECK_TOKEN"]
    return h


def launch(p):
    """Chromium for the live checks. LIVE_CHECK_HEADED=1 runs a visible browser (under a virtual display in CI),
    which often gets through JavaScript challenges that block headless browsers."""
    headed = os.environ.get("LIVE_CHECK_HEADED") == "1"
    return p.chromium.launch(headless=not headed, args=["--disable-blink-features=AutomationControlled"])


def credential_status():
    """Whether each credential reached this run. Reports only "set (N characters)" or "not set", never the value."""
    def s(name):
        v = os.environ.get(name, "")
        return f"set ({len(v)} characters)" if v else "not set"
    return {"CF_ACCESS_CLIENT_ID": s("CF_ACCESS_CLIENT_ID"),
            "CF_ACCESS_CLIENT_SECRET": s("CF_ACCESS_CLIENT_SECRET"),
            "LIVE_CHECK_TOKEN": s("LIVE_CHECK_TOKEN")}


def state(pg):
    text = (pg.evaluate("document.body ? document.body.innerText : ''") or "").lower()
    title = (pg.title() or "").lower()
    if any(m in text or m in title for m in LOGIN_MARKERS):
        return "login"
    if any(m in text for m in CHALLENGE_MARKERS):
        return "challenge"
    return "app" if pg.evaluate("typeof go === 'function' && !!document.getElementById('upd')") else "no-app"


def wait_for_app(pg, seconds=20):
    st = "no-app"
    for _ in range(seconds):
        st = state(pg)
        if st in ("app", "login", "challenge"):
            return st          # neither a login nor a challenge clears by waiting in an automated browser
        pg.wait_for_timeout(1000)
    return st


def stop_not_verified(reason):
    print("NOT VERIFIED: " + reason)
    sys.exit(NOT_VERIFIED)


REASONS = {
    "login": "behind Cloudflare Access (a login page answered), so the app was not reached. Add the Access service token secrets, see the README",
    "challenge": "blocked by bot protection (a challenge page answered), so the app was not reached. LIVE_CHECK_TOKEN is " + credential_status()["LIVE_CHECK_TOKEN"] + " in this run",
    "no-app": "the app did not load on this address",
}


def stop_if_not_app(st):
    if st != "app":
        stop_not_verified(REASONS.get(st, st))
