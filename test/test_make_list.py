"""Checks for scripts/make_list.py: the slim list file must be a faithful copy of the full file without price history."""
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import make_list as M  # noqa: E402

fails = 0


def ok(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    if not c:
        fails += 1


def stock(sym, n=300):
    return {"symbol": sym, "name": sym + " Ltd", "sector": "Energy", "price": 100.5, "chg1d": 0.2, "pe": None,
            "above200": True, "scores": {"total": 55, "quality": 60}, "signals": ["x"],
            "hist": {"c": [1.5] * n, "v": [10] * n, "t": list(range(n))}}


full = {"updated": "2026-12-19T09:51+00:00", "niftyRet6m": 6.5, "failed": ["BAD"], "stocks": [stock("AAA"), stock("BBB")]}
small = M.slim(full)
ok(all("hist" not in s for s in small["stocks"]), "history is removed from every stock")
ok([s["symbol"] for s in small["stocks"]] == ["AAA", "BBB"], "same stocks in the same order")
ok(small["stocks"][0]["scores"] == {"total": 55, "quality": 60} and small["stocks"][0]["signals"] == ["x"], "scores and signals are kept")
ok(small["stocks"][0]["pe"] is None and small["stocks"][0]["above200"] is True, "null and true values are kept as they are")
ok(small["updated"] == full["updated"] and small["niftyRet6m"] == 6.5 and small["failed"] == ["BAD"], "top-level fields are kept")
ok("hist" in full["stocks"][0], "the input is not changed")

with tempfile.TemporaryDirectory() as d:
    src, dst = os.path.join(d, "full.json"), os.path.join(d, "out", "list.json")
    Path(src).write_text(json.dumps(full), encoding="utf-8")
    n, a, b = M.build(src, dst)
    got = json.loads(Path(dst).read_text(encoding="utf-8"))
    ok(n == 2 and got == small, "build writes the file and it reads back the same")
    ok(b < a * 0.25, "the list file is much smaller (%d of %d bytes)" % (b, a))
    ok(not [f for f in os.listdir(os.path.join(d, "out")) if f.endswith(".tmp")], "no temporary file is left behind")

    # a good list file must survive a bad run
    Path(dst).write_text('{"keep":"me"}', encoding="utf-8")
    Path(src).write_text('{"stocks": []}', encoding="utf-8")
    ok(M.main(["x", src, dst]) == 1 and Path(dst).read_text() == '{"keep":"me"}', "an empty input is refused and the old list file stays")
    Path(src).write_text("not json", encoding="utf-8")
    ok(M.main(["x", src, dst]) == 1 and Path(dst).read_text() == '{"keep":"me"}', "broken JSON is refused and the old list file stays")
    Path(src).write_text('{"stocks":[{"name":"no symbol"}]}', encoding="utf-8")
    ok(M.main(["x", src, dst]) == 1, "a stock without a symbol is refused")
    Path(src).write_text('{"stocks":[{"symbol":"A","price":NaN}]}', encoding="utf-8")
    ok(M.main(["x", src, dst]) == 1 and Path(dst).read_text() == '{"keep":"me"}', "NaN is refused")
    ok(M.main(["x"]) == 2, "wrong arguments print the usage")

# the checker catches a list file that does not match
bad = json.loads(json.dumps(M.slim(full)))
bad["stocks"][1]["price"] = 999
try:
    M.check(full, bad)
    ok(False, "a changed price is caught")
except ValueError:
    ok(True, "a changed price is caught")
bad = json.loads(json.dumps(M.slim(full)))
bad["stocks"].pop()
try:
    M.check(full, bad)
    ok(False, "a missing stock is caught")
except ValueError:
    ok(True, "a missing stock is caught")
bad = json.loads(json.dumps(M.slim(full)))
bad["stocks"][0]["hist"] = {}
try:
    M.check(full, bad)
    ok(False, "history left in the list file is caught")
except ValueError:
    ok(True, "history left in the list file is caught")

# the published pair in this repo agree
fp, lp = ROOT / "public" / "data-full.json", ROOT / "public" / "data-list.json"
if fp.exists() and lp.exists():
    F, S = json.loads(fp.read_text(encoding="utf-8")), json.loads(lp.read_text(encoding="utf-8"))
    try:
        M.check(F, S, fp.stat().st_size, lp.stat().st_size)
        ok(True, "public/data-list.json matches public/data-full.json (%d stocks)" % len(S["stocks"]))
    except ValueError as e:
        ok(False, "published list file is stale or wrong: %s" % e)
    ok(lp.stat().st_size < 2_000_000, "published list file is under 2 MB (%d bytes)" % lp.stat().st_size)
print("%d FAILED" % fails if fails else "ALL PASS")
sys.exit(1 if fails else 0)
