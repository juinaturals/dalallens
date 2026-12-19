"""Plan full-universe scoring in shards.

Reads public/all.json (every listed NSE/BSE equity), de-duplicates and sorts the symbols,
then splits them into fixed-size shards so each GitHub job scores one shard and finishes.

Usage (from the repo root):
  python scripts/shard_plan.py                      write history/scan_plan.json
  python scripts/shard_plan.py --size 150           change shard size (default 150)
  python scripts/shard_plan.py --sample 20          dry run: a small, deterministic sample from every shard
  python scripts/shard_plan.py --matrix             print shard ids as JSON (for a GitHub matrix)

Nothing here calls the network. It only plans. The scoring job reads the plan.
"""
import argparse
import json
import re
import sys
from pathlib import Path

SYM_RE = re.compile(r"^[A-Z0-9&\-]{1,20}$")
ROOT = Path(__file__).resolve().parent.parent
ALL = ROOT / "public" / "all.json"
PLAN = ROOT / "history" / "scan_plan.json"


def load_symbols(path=ALL):
    rows = json.loads(Path(path).read_text(encoding="utf-8"))
    syms, bad = set(), []
    for r in rows:
        if isinstance(r, dict):
            s = r.get("symbol") or ""
        elif isinstance(r, list):          # public/all.json rows: [symbol, name, price, day %, 6m %, flag]
            s = r[0] if r else ""
        else:
            s = r or ""
        s = str(s).strip().upper()
        if SYM_RE.match(s):
            syms.add(s)
        else:
            bad.append(s)
    return sorted(syms), bad


def build(symbols, size):
    if size < 1:
        raise ValueError("shard size must be at least 1")
    shards = []
    for i in range(0, len(symbols), size):
        shards.append({"id": len(shards) + 1, "symbols": symbols[i:i + size]})
    return {"total": len(symbols), "shardSize": size, "shardCount": len(shards), "shards": shards}


def validate(plan, expected_symbols):
    """Every symbol appears exactly once, every shard is within the size, counts agree."""
    seen = [s for sh in plan["shards"] for s in sh["symbols"]]
    problems = []
    if len(seen) != len(set(seen)):
        problems.append("a symbol appears in more than one shard")
    if set(seen) != set(expected_symbols):
        problems.append("the shards do not cover the universe exactly")
    if any(len(sh["symbols"]) > plan["shardSize"] for sh in plan["shards"]):
        problems.append("a shard is larger than the shard size")
    if plan["shardCount"] != len(plan["shards"]) or plan["total"] != len(expected_symbols):
        problems.append("the summary counts do not match")
    return problems


def sample(plan, per_shard):
    """Deterministic dry run: the first N symbols of every shard."""
    picked = [{"id": sh["id"], "symbols": sh["symbols"][:per_shard]} for sh in plan["shards"]]
    return {"total": sum(len(p["symbols"]) for p in picked), "shardSize": per_shard,
            "shardCount": len(picked), "shards": picked, "dryRun": True}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", type=int, default=150)
    ap.add_argument("--sample", type=int, default=0)
    ap.add_argument("--matrix", action="store_true")
    ap.add_argument("--all", default=str(ALL))
    ap.add_argument("--out", default=str(PLAN))
    a = ap.parse_args(argv)

    syms, bad = load_symbols(a.all)
    if not syms:
        sys.exit("No valid symbols in " + a.all)
    plan = build(syms, a.size)
    problems = validate(plan, syms)
    if problems:
        sys.exit("Plan failed validation: " + "; ".join(problems))
    if a.matrix:
        print(json.dumps([sh["id"] for sh in plan["shards"]]))
        return 0
    if a.sample:
        plan = sample(plan, a.sample)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(plan, separators=(",", ":")), encoding="utf-8")
    print(f"{plan['total']} symbols in {plan['shardCount']} shards of up to {plan['shardSize']}"
          f"{' (dry run)' if a.sample else ''}; skipped {len(bad)} unreadable rows -> {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
