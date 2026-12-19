"""Checks a new full-universe scores file before it can be published.

Usage: python scripts/validate_scores.py <new_file> [previous_file] [universe_count]
Exit code 0 = safe to publish. Non-zero = print the reasons and keep the old file.

Rules (all must pass):
  - valid JSON with no NaN or Infinity
  - at least 90% of the listed universe is scored (when universe_count is given)
  - not more than 20% fewer stocks than the previous published file
  - every stock has a symbol and the same set of fields as the rest (at least 98% agree)
  - Nifty 6-month return is a number, and the file has an updated time
"""
import json
import sys
from collections import Counter
from pathlib import Path

MIN_COVERAGE = 0.90
MAX_DROP = 0.20
FIELD_AGREE = 0.98


def _reject(c):
    raise ValueError("invalid number in file: " + c)


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=_reject)


def expected(all_path="public/all.json", progress_path="history/progress.json"):
    """Stocks that can be scored: listed stocks minus the ones history-fetch found no data for."""
    listed = [r[0] for r in json.loads(Path(all_path).read_text(encoding="utf-8")) if r]
    try:
        nodata = set(json.loads(Path(progress_path).read_text(encoding="utf-8")).get("nodata") or [])
    except Exception:
        nodata = set()
    return sum(1 for sym in listed if sym not in nodata)


def validate(new, previous=None, universe_count=None):
    problems = []
    stocks = new.get("stocks") if isinstance(new, dict) else None
    if not isinstance(stocks, list) or not stocks:
        return ["no stocks in the new file"]
    n = len(stocks)
    if universe_count and n < MIN_COVERAGE * universe_count:
        problems.append(f"only {n} of {universe_count} stocks scored (need {MIN_COVERAGE:.0%})")
    prev_n = len((previous or {}).get("stocks") or []) if isinstance(previous, dict) else 0
    if prev_n and n < (1 - MAX_DROP) * prev_n:
        problems.append(f"{n} stocks is more than {MAX_DROP:.0%} below the previous {prev_n}")
    if not all(isinstance(s, dict) and s.get("symbol") for s in stocks):
        problems.append("some stocks have no symbol")
    keysets = Counter(tuple(sorted(s.keys())) for s in stocks if isinstance(s, dict))
    if keysets:
        common, count = keysets.most_common(1)[0]
        if count < FIELD_AGREE * n:
            problems.append(f"only {count} of {n} stocks share the same fields")
    if not isinstance(new.get("niftyRet6m"), (int, float)):
        problems.append("Nifty 6-month return is missing")
    if not new.get("updated"):
        problems.append("the file has no updated time")
    return problems


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if not argv:
        sys.exit(__doc__)
    try:
        new = load(argv[0])
    except Exception as e:
        print("cannot read the new file: " + str(e)); return 1
    prev = None
    if len(argv) > 1 and Path(argv[1]).exists():
        try:
            prev = load(argv[1])
        except Exception:
            prev = None
    universe = int(argv[2]) if len(argv) > 2 else expected()
    problems = validate(new, prev, universe)
    if problems:
        print("NOT publishing: " + "; ".join(problems))
        return 1
    print(f"OK: {len(new['stocks'])} stocks, safe to publish")
    return 0


if __name__ == "__main__":
    sys.exit(main())
