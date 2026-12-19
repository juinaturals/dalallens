"""Builds the slim list file for the screens: public/data-list.json.

Usage: python scripts/make_list.py <full_file> <out_file>
The full file (data-full.json) carries each stock's price history, which is about 96% of its size.
The list file keeps every other field (price, change, 52-week range, ratios, scores, signals) and drops "hist".
Charts and Ideas keep loading price history one stock at a time (/api/stock/<symbol>), so nothing is lost.

Exit code 0 = written. Non-zero = nothing was written and the reasons are printed.
Checks before writing: valid JSON, at least one stock, the same stocks in the same order, every other field unchanged,
no "hist" left, and the result is much smaller than the input.
"""
import json
import os
import sys
import tempfile
from pathlib import Path

DROP = ("hist",)


def _reject(c):
    raise ValueError("invalid number in file: " + c)


def slim(full):
    """Return the list payload: the same file without per-stock history."""
    if not isinstance(full, dict) or not isinstance(full.get("stocks"), list):
        raise ValueError("input has no stocks list")
    stocks = []
    for s in full["stocks"]:
        if not isinstance(s, dict) or not s.get("symbol"):
            raise ValueError("a stock without a symbol was found")
        stocks.append({k: v for k, v in s.items() if k not in DROP})
    out = {k: v for k, v in full.items() if k != "stocks"}
    out["stocks"] = stocks
    return out


def check(full, small, full_bytes=None, small_bytes=None):
    """Raise ValueError unless the list file is a faithful copy of the full file without history."""
    fs, ss = full["stocks"], small["stocks"]
    if not fs:
        raise ValueError("the full file has no stocks")
    if [s["symbol"] for s in fs] != [s["symbol"] for s in ss]:
        raise ValueError("stocks differ between the full file and the list file")
    for a, b in zip(fs, ss):
        if any(k in b for k in DROP):
            raise ValueError(a["symbol"] + ": history was not removed")
        for k, v in a.items():
            if k not in DROP and b.get(k) != v:
                raise ValueError(a["symbol"] + ": field " + k + " changed")
        if set(b) != set(a) - set(DROP):
            raise ValueError(a["symbol"] + ": fields differ")
    for k in full:
        if k != "stocks" and small.get(k) != full[k]:
            raise ValueError("top-level field " + k + " changed")
    if full_bytes and small_bytes and any("hist" in s for s in fs) and small_bytes > full_bytes * 0.25:
        raise ValueError("the list file is not much smaller than the full file (%d of %d bytes)" % (small_bytes, full_bytes))


def build(src, dst):
    raw = Path(src).read_bytes()
    full = json.loads(raw.decode("utf-8"), parse_constant=_reject)
    small = slim(full)
    text = json.dumps(small, separators=(",", ":"), ensure_ascii=False)
    check(full, json.loads(text), len(raw), len(text.encode("utf-8")))
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(dst.parent), prefix=".list-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, dst)  # all or nothing: a half-written file is never left in place
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return len(small["stocks"]), len(raw), len(text.encode("utf-8"))


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    try:
        n, a, b = build(argv[1], argv[2])
    except Exception as e:  # keep the old list file untouched on any problem
        print("NOT WRITTEN: %s" % e)
        return 1
    print("wrote %s: %d stocks, %.1f MB -> %.2f MB" % (argv[2], n, a / 1e6, b / 1e6))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
