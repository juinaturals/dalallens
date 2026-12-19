"""Offline checks for scripts/shard_plan.py: coverage, sizes, validation and dry run."""
import sys, json, tempfile, os
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import shard_plan as P

fails = 0
def ok(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails += 1

syms = [f"S{i:04d}" for i in range(401)]
plan = P.build(syms, 150)
ok(plan["shardCount"] == 3 and plan["total"] == 401, "401 symbols make 3 shards of up to 150")
ok(P.validate(plan, syms) == [], "a correct plan validates")
ok([len(s["symbols"]) for s in plan["shards"]] == [150, 150, 101], "shard sizes are 150, 150, 101")
bad = json.loads(json.dumps(plan)); bad["shards"][0]["symbols"].append(bad["shards"][1]["symbols"][0])
ok(P.validate(bad, syms) != [], "a symbol in two shards is caught")
miss = json.loads(json.dumps(plan)); miss["shards"][2]["symbols"].pop()
ok(P.validate(miss, syms) != [], "a missing symbol is caught")
ok(P.validate(P.build(syms, 1), syms) == [], "shard size 1 still validates")
d = P.sample(plan, 20)
ok(d["dryRun"] is True and d["total"] == 60 and d["shardCount"] == 3, "dry run takes 20 per shard")
ok(d["shards"][0]["symbols"] == syms[:20], "dry run sample is deterministic (first symbols of shard 1)")
ok(P.sample(plan, 20) == d, "dry run repeats exactly")

with tempfile.TemporaryDirectory() as t:
    src = Path(t) / "all.json"
    src.write_text(json.dumps([{"symbol": " reliance "}, {"symbol": "RELIANCE"}, {"symbol": "TCS"},
                               {"symbol": "bad symbol!"}, {"symbol": "M&M"}]))
    got, bad_rows = P.load_symbols(src)
    ok(got == ["M&M", "RELIANCE", "TCS"], "symbols are trimmed, uppercased, de-duplicated and sorted")
    ok(bad_rows == ["BAD SYMBOL!"], "unreadable symbols are reported, not silently used")
    out = Path(t) / "plan.json"
    rc = P.main(["--all", str(src), "--size", "2", "--out", str(out)])
    ok(rc == 0 and json.loads(out.read_text())["shardCount"] == 2, "main writes a valid plan file")

with tempfile.TemporaryDirectory() as t2:
    src2 = Path(t2) / "all.json"
    src2.write_text(json.dumps([["20MICRONS", "20 Microns Limited", 167.58, -0.2, -8.9, 0],
                                ["RELIANCE", "Reliance", 1246, 1.0, 2.0, 1]]))
    got2, _ = P.load_symbols(src2)
    ok(got2 == ["20MICRONS", "RELIANCE"], "array rows from all.json are read (symbol is the first field)")
ok(P.build([], 5)["shardCount"] == 0 and P.validate(P.build([], 5), []) == [], "empty universe gives an empty valid plan")
try:
    P.build(syms, 0); ok(False, "shard size 0 is refused")
except ValueError:
    ok(True, "shard size 0 is refused")

real = ROOT = Path(__file__).resolve().parents[1]
syms_real, _ = P.load_symbols(real / "public" / "all.json")
rp = P.build(syms_real, 150)
ok(P.validate(rp, syms_real) == [], f"the real universe ({len(syms_real)} symbols) plans and validates")
print("ALL PASS" if fails == 0 else f"{fails} FAILED")
sys.exit(1 if fails else 0)
