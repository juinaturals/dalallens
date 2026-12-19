"""Offline checks: universe sources, shards, dry-run sample, and the shard merge. No network."""
import sys, json, tempfile, subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts")); sys.path.insert(0, str(ROOT / "test"))
import mock_yf; sys.modules["yfinance"] = mock_yf  # fetch_data imports yfinance at load time
import fetch_data as F
import merge_shards as M

fails = 0
def ok(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails += 1

csv_rows = F.universe_rows(source="csv")
ok(len(csv_rows) == 36, "default source is universe.csv with 36 stocks (unchanged)")
shards = [F.universe_rows(source="csv", index=i, count=3) for i in range(3)]
flat = [r["symbol"] for sh in shards for r in sh]
ok(sorted(flat) == sorted(r["symbol"] for r in csv_rows) and len(flat) == 36, "3 shards cover the 36 stocks exactly once")
ok(F.universe_rows(source="csv", index=1, count=3, sample=2) == shards[1][:2], "dry run keeps the first 2 per shard")
for bad in [(0, 0), (3, 3), (-1, 2)]:
    try:
        F.universe_rows(source="csv", index=bad[0], count=bad[1]); ok(False, f"bad shard {bad} refused")
    except ValueError:
        ok(True, f"bad shard {bad} refused")
try:
    F.universe_rows(source="nope"); ok(False, "unknown source refused")
except ValueError:
    ok(True, "unknown source refused")

with tempfile.TemporaryDirectory() as t:
    src = Path(t) / "all.json"
    src.write_text(json.dumps([["RELIANCE", "Reliance", 1, 0, 0, 0], ["RELIANCE", "dup", 1, 0, 0, 0],
                               ["TCS.BO", "bse", 1, 0, 0, 0], ["", "empty", 1, 0, 0, 0],
                               ["infy", "Infosys", 1, 0, 0, 0]]))
    rows = F.universe_rows(source="all", all_path=src)
    ok([r["symbol"] for r in rows] == ["RELIANCE", "INFY"], "all source: de-duplicated, .BO and blank rows dropped, uppercased")
    ok(all(r["sector"] == "" for r in rows), "all source leaves sector blank (Yahoo sector is used)")

real = F.universe_rows(source="all")
ok(len(real) > 2000 and len({r["symbol"] for r in real}) == len(real), f"real listed universe: {len(real)} unique stocks")
joined = [F.universe_rows(source="all", index=i, count=18) for i in range(18)]
ok(sum(len(j) for j in joined) == len(real), "18 shards of the real universe cover every stock once")

merged = M.merge([
    {"niftyRet6m": None, "failed": ["X1"], "stocks": [{"symbol": "AAA"}]},
    {"niftyRet6m": 4.2, "failed": ["AAA", "X2"], "stocks": [{"symbol": "BBB"}, {"symbol": "AAA", "v": 2}]},
])
ok([s["symbol"] for s in merged["stocks"]] == ["AAA", "BBB"], "merge: stocks unique and sorted")
ok(merged["stocks"][0].get("v") == 2, "merge: later shard wins for a duplicate stock")
ok(merged["failed"] == ["X1", "X2"], "merge: a stock that was scored is not listed as failed")
ok(merged["niftyRet6m"] == 4.2, "merge: Nifty return taken from the first shard that has it")

with tempfile.TemporaryDirectory() as t:
    d = Path(t)
    (d / "shard-0.json").write_text(json.dumps({"stocks": [{"symbol": "AAA"}], "failed": []}))
    out = d / "data.json"
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "merge_shards.py"), str(d), "2", str(out)], capture_output=True, text=True)
    ok(r.returncode != 0 and not out.exists(), "a missing shard blocks the merge and leaves the data untouched")
    (d / "shard-1.json").write_text(json.dumps({"stocks": [{"symbol": "BBB"}], "failed": []}))
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "merge_shards.py"), str(d), "2", str(out)], capture_output=True, text=True)
    ok(r.returncode == 0 and json.loads(out.read_text())["stocks"][1]["symbol"] == "BBB", "all shards present: merged file is written")

import validate_scores as V
good = {"updated": "2026-12-19T00:00Z", "niftyRet6m": 3.1,
        "stocks": [{"symbol": f"S{i}", "name": "n", "score": i} for i in range(1900)]}
ok(V.validate(good, None, 2000) == [], "a complete, consistent file passes")
ok(any("only" in p for p in V.validate({**good, "stocks": good["stocks"][:500]}, None, 2000)), "low coverage is blocked")
ok(any("below" in p for p in V.validate({**good, "stocks": good["stocks"][:1200]}, good, 1300)), "a big drop from the last file is blocked")
bad_fields = {**good, "stocks": good["stocks"][:1000] + [{"symbol": f"X{i}", "other": 1} for i in range(900)]}
ok(any("same fields" in p for p in V.validate(bad_fields, None, 1900)), "inconsistent fields are blocked")
ok(any("no symbol" in p for p in V.validate({**good, "stocks": [{"name": "x"}] + good["stocks"][1:]}, None, 1900)), "a stock without a symbol is blocked")
ok(any("Nifty" in p for p in V.validate({**good, "niftyRet6m": None}, None, 1900)), "missing Nifty return is blocked")
ok(any("updated" in p for p in V.validate({**good, "updated": ""}, None, 1900)), "missing updated time is blocked")
ok(V.validate({"stocks": []}) != [], "an empty file is blocked")
import tempfile as _t
with _t.TemporaryDirectory() as td:
    f = Path(td) / "n.json"; f.write_text('{"updated":"x","niftyRet6m":NaN,"stocks":[{"symbol":"A"}]}')
    try:
        V.load(f); ok(False, "NaN in a file is refused")
    except ValueError:
        ok(True, "NaN in a file is refused")
    f.write_text(json.dumps(good)); prev = Path(td) / "p.json"; prev.write_text(json.dumps(good))
    rc = V.main([str(f), str(prev), "2000"]); ok(rc == 0, "validator passes a good file end to end")
    rc = V.main([str(Path(td) / "missing.json")]); ok(rc != 0, "a missing file is blocked")
import tempfile as _tf2
with _tf2.TemporaryDirectory() as td2:
    a = Path(td2) / "all.json"; pr = Path(td2) / "progress.json"
    a.write_text(json.dumps([["A", "a", 1, 0, 0, 0], ["B", "b", 1, 0, 0, 0], ["C", "c", 1, 0, 0, 0]]))
    pr.write_text(json.dumps({"nodata": {"B": 1}}))
    ok(V.expected(a, pr) == 2, "expected count = listed minus no-data stocks")
    ok(V.expected(a, Path(td2) / "missing.json") == 3, "expected count falls back to all listed if progress is missing")
real_expected = V.expected()
ok(real_expected > 2000, f"real expected count is {real_expected} (listed minus no-data)")
print("ALL PASS" if fails == 0 else f"{fails} FAILED")
sys.exit(1 if fails else 0)
