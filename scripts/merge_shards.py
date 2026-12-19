"""Merge full-universe shard outputs into one data file.

Usage: python scripts/merge_shards.py <shard_dir> <shard_count> [out_file]
Reads <shard_dir>/shard-0.json .. shard-<count-1>.json (written by fetch_data.py with DATA_FILE set).
Refuses to write unless every shard is present, so a partial run never replaces the portal's data.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def merge(payloads):
    by_sym, failed, nifty = {}, set(), None
    for p in payloads:
        if not isinstance(p, dict):
            continue
        for s in p.get("stocks") or []:
            if isinstance(s, dict) and s.get("symbol"):
                by_sym[s["symbol"]] = s
        failed.update(p.get("failed") or [])
        if nifty is None and p.get("niftyRet6m") is not None:
            nifty = p["niftyRet6m"]
    return {
        "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "niftyRet6m": nifty,
        "failed": sorted(failed - set(by_sym)),
        "stocks": [by_sym[k] for k in sorted(by_sym)],
    }


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) < 2:
        sys.exit(__doc__)
    shard_dir, count = Path(argv[0]), int(argv[1])
    out = Path(argv[2]) if len(argv) > 2 else ROOT / "public" / "data.json"
    if count < 1:
        sys.exit("shard count must be at least 1")
    missing = [i for i in range(count) if not (shard_dir / f"shard-{i}.json").exists()]
    if missing:
        sys.exit(f"Missing shards {missing}; leaving {out} untouched.")
    payloads = [json.loads((shard_dir / f"shard-{i}.json").read_text(encoding="utf-8")) for i in range(count)]
    merged = merge(payloads)
    if not merged["stocks"]:
        sys.exit(f"No stocks in any shard; leaving {out} untouched.")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(merged, separators=(",", ":")), encoding="utf-8")
    print(f"Merged {len(merged['stocks'])} stocks, {len(merged['failed'])} failed -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
