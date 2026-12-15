"""Shared guard for live checks. It tells apart three cases, so a blocked page can never count as a pass or a fail:
  "app"       the DalalLens app loaded and can be tested
  "challenge" a bot-protection page answered instead (for example Cloudflare's "security verification")
  "no-app"    the address answered, but the app did not load
Anything other than "app" is reported as NOT VERIFIED and exits with code 2.
"""
import sys

CHALLENGE_MARKERS = ["performing security verification", "just a moment", "verify you are not a bot", "ray id"]
NOT_VERIFIED = 2


def state(pg):
    text = (pg.evaluate("document.body ? document.body.innerText : ''") or "").lower()
    if any(m in text for m in CHALLENGE_MARKERS):
        return "challenge"
    return "app" if pg.evaluate("typeof go === 'function' && !!document.getElementById('upd')") else "no-app"


def wait_for_app(pg, seconds=20):
    st = "no-app"
    for _ in range(seconds):
        st = state(pg)
        if st in ("app", "challenge"):
            return st          # a challenge does not clear by waiting in an automated browser
        pg.wait_for_timeout(1000)
    return st


def stop_not_verified(reason):
    print("NOT VERIFIED: " + reason)
    sys.exit(NOT_VERIFIED)


def stop_if_not_app(st):
    if st == "challenge":
        stop_not_verified("blocked by bot protection (a challenge page answered), so the app was not reached")
    if st != "app":
        stop_not_verified("the app did not load on this address")
