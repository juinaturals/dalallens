"""Live check: phone check page, trim-rule test and action-consistency test against a live site.
Prints the reason for every result in the log, and writes live-report.json.
A check counts as verified only if it passed on the live site. Exit codes: 0 all passed, 1 a failure, 2 not verified.
Usage: python3 test/live_check.py https://your-site
"""
import json, subprocess, sys, datetime, os
from playwright.sync_api import sync_playwright

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
from live_guard import wait_for_app, live_headers, credential_status

base = sys.argv[1].rstrip("/")
report = {"url": base, "at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "checks": {}, "credentials_in_this_run": credential_status()}


def show(name, result):
    print(f"\n===== {name}: {result['status']} =====", flush=True)
    text = result.get("output") or result.get("detail") or ""
    if result.get("page_text"):
        text += "\n--- page text the address served (first 600 characters) ---\n" + result["page_text"]
    if text:
        print(text.rstrip()[-3000:], flush=True)


with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers=live_headers()).new_page()
    try:
        pg.goto(base + "/", timeout=60000)
        st = wait_for_app(pg)
        result = {"status": st, "passed": st == "app", "not_verified": st != "app",
                  "detail": {"app": "the app loaded on this address",
                             "login": "NOT VERIFIED: Cloudflare Access login page answered instead of the app. Add the Access service token secrets",
                             "challenge": "NOT VERIFIED: bot protection answered instead of the app. Add the LIVE_CHECK_TOKEN secret",
                             "no-app": "NOT VERIFIED: the address answered but the app did not load"}[st]}
        if st != "app":
            # Record what the address actually served, so the report shows the cause.
            result["page_title"] = pg.title()[:200]
            result["page_text"] = (pg.evaluate("document.body ? document.body.innerText : ''") or "")[:600]
            result["page_has_go"] = pg.evaluate("typeof go")
            result["page_has_upd"] = pg.evaluate("!!document.getElementById('upd')")
            result["detail"] += f" | page title: {result['page_title']!r} | go is {result['page_has_go']} | header element present: {result['page_has_upd']}"
    except Exception as e:
        result = {"status": "error", "passed": False, "not_verified": False, "detail": f"error: {str(e)[:300]}"}
    report["checks"]["phone_check_page"] = result
    show("phone_check_page", result)
    b.close()

for name, script in [("trim_rule", "test_trim_rule.py"), ("action_consistency", "test_action_consistency.py")]:
    r = subprocess.run([sys.executable, os.path.join(here, script), base], capture_output=True, text=True, timeout=900)
    result = {"status": {0: "passed", 1: "failed", 2: "not verified"}.get(r.returncode, f"exit {r.returncode}"),
              "exit_code": r.returncode, "passed": r.returncode == 0, "not_verified": r.returncode == 2,
              "output": (r.stdout + r.stderr)[-3000:]}
    report["checks"][name] = result
    show(name, result)

report["verified_on_live_data"] = [k for k, v in report["checks"].items() if v.get("passed")]
report["all_passed"] = all(v.get("passed") for v in report["checks"].values())
json.dump(report, open("live-report.json", "w"), indent=2)

print("\n===== credentials in this run (names only) =====", flush=True)
for k, v in report["credentials_in_this_run"].items():
    print(f"{k}: {v}", flush=True)
print("\n===== summary =====", flush=True)
for k, v in report["checks"].items():
    print(("PASS " if v.get("passed") else "NOT VERIFIED " if v.get("not_verified") else "FAIL ") + k, flush=True)
if report["all_passed"]:
    sys.exit(0)
sys.exit(2 if all(v.get("passed") or v.get("not_verified") for v in report["checks"].values()) else 1)
