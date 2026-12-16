"""Monthly valuation archive -> public/valuation/YYYY-MM.bin (gzip JSON). Built from dd.bin, so no network.

Each file holds, for every stock with a price: price, PE, PB, market cap and the next results date, as they stood
on the last run of that month. The file is rewritten on each run, so it ends the month holding that month's figures.
Nothing is estimated. This is what lets a valuation rule be tested on past months without hindsight:
each month shows what was known then, not today's values.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dlstore as S  # noqa: E402

COLS = ["px", "pe", "pb", "mc", "nr"]


def build(dd):
    cols = dd.get("cols") or []
    idx = [cols.index(c) if c in cols else None for c in COLS]
    rows = {}
    for sym, r in (dd.get("rows") or {}).items():
        vals = [r[i] if i is not None and i < len(r) else None for i in idx]
        if not isinstance(vals[0], (int, float)) or vals[0] <= 0:
            continue                                 # no price, nothing to archive
        rows[sym] = [round(v, 4) if isinstance(v, float) else v for v in vals]
    asof = str(dd.get("asOf") or "")
    return {"v": 1, "asOf": asof, "month": asof[:7], "cols": COLS, "rows": rows}


def main():
    dd = S.load_gz(S.DAILY)
    if not dd:
        print("no daily table yet; nothing archived")
        return
    snap = build(dd)
    if not snap["month"]:
        print("daily table has no date; nothing archived")
        return
    path = S.PUB / "valuation" / (snap["month"] + ".bin")
    b, _ = S.dump_gz(snap, path)
    scores = S.PUB / "fs.bin"  # company scores as they stood this month, for testing quality filters later
    if scores.exists():
        (path.parent / ("quality-" + snap["month"] + ".bin")).write_bytes(scores.read_bytes())
    print(f"{snap['month']}: {len(snap['rows'])} stocks, {b} bytes")


if __name__ == "__main__":
    main()
