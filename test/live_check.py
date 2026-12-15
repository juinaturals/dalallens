"""Live check: runs the phone check page, the trim-rule test and the action-consistency test against a live site.
Writes live-report.json. A check is "verified on live data" only if it passed on the live site.
Usage: python3 test/live_check.py https://your-site
"""
import json, subprocess, sys, datetime, os
from playwright.sync_api import sync_playwright

base = sys.argv[1].rstrip("/")
here = os.path.dirname(os.path.abspath(__file__))
report = {"url": base, "at": datetime.datetime.utcnow().isoformat() + "Z", "checks": {}}

with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 390, "height": 844})
    try:
        pg.goto(base + "/check.html", timeout=60000); pg.wait_for_timeout(8000)
        text = pg.evaluate("document.body.innerText")
        report["checks"]["phone_check_page"] = {"status": "ran", "text": text[:4000],
            "passed": ("fail" not in text.lower()) and ("error" not in text.lower())}
    except Exception as e:
        report["checks"]["phone_check_page"] = {"status": "error", "passed": False, "detail": str(e)[:200]}
    b.close()

for name, script in [("trim_rule", "test_trim_rule.py"), ("action_consistency", "test_action_consistency.py")]:
    r = subprocess.run([sys.executable, os.path.join(here, script), base], capture_output=True, text=True, timeout=900)
    report["checks"][name] = {"exit_code": r.returncode, "passed": r.returncode == 0,
        "not_verified": r.returncode == 2, "output": (r.stdout + r.stderr)[-3000:]}

verified = [k for k, v in report["checks"].items() if v.get("passed")]
report["verified_on_live_data"] = verified
report["all_passed"] = all(v.get("passed") for v in report["checks"].values())
json.dump(report, open("live-report.json", "w"), indent=2)
for k, v in report["checks"].items():
    print(("PASS " if v.get("passed") else "NOT VERIFIED " if v.get("not_verified") else "FAIL ") + k)
sys.exit(0 if report["all_passed"] else 1)
