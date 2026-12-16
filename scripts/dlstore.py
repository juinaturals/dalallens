"""Shared helpers for the compressed company-data store.

Layout (all under public/):
  dq/S/SYMBOL.bin quarterly tier, in folders by first letter (0-9 and _ for others, so no folder nears GitHub's
                  1,000-entry listing cap). One gzip-compressed JSON file per stock: results, balance sheet, cash flow,
                  dividends, splits, holders, profile. Fetched once per quarter, when the company reports.
  dd.bin          daily tier. One gzip-compressed JSON table for every stock: price, returns, RSI, volume,
                  PE, PB, market cap, dividend yield, analyst targets, next results date, data status.
  fs.bin          research table: one gzip JSON table with a 0-100 score, sub-scores, verdict and reasons for every stock
                  (built by scripts/build_scores.py from dq + dd, no network)
  dm.json         tiny uncompressed manifest (dates and counts) for humans and for monitoring.

The browser decompresses with the built-in DecompressionStream, so no library is needed.
Files are written with a fixed gzip timestamp, so unchanged data gives identical bytes and git stores no change.
"""
import csv
import gzip
import json
import os
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUB = Path(os.environ.get("DL_PUBLIC", ROOT / "public"))
QDIR = PUB / "dq"
DAILY = PUB / "dd.bin"
MANIFEST = PUB / "dm.json"

SCHEMA = 3

# Column order of the daily table. The browser reads the names from the file itself, so this can grow.
DAILY_COLS = [
    "sm",    # steadiness rank: 6-month return / daily volatility
    "px",    # last close, rupees
    "chg",   # 1-day change, %
    "hi52", "lo52",
    "r1m", "r6m", "r1y",          # returns, %
    "a50", "a200",                # 1 if price is above the 50 / 200 day average
    "rsi",
    "vol",                        # 20-day average volume, shares
    "vsr",                        # volume surge: 5-day average / 50-day average
    "tov",                        # 20-day average traded value, rupees crore
    "pe", "pb",                   # computed each day from the day's price and the saved per-share figures
    "mc",                         # market cap, rupees crore
    "dy",                         # trailing 12-month dividend yield, %
    "tp", "tl", "th", "na", "rec",  # analyst target mean / low / high, number of analysts, consensus
    "beta",
    "an",    # date the analyst and beta columns were last refreshed
    "qf",    # date the quarterly-tier file was fetched
    "st",    # status: ok / nodata / pending
    "nr",    # results date (upcoming, or the recent one we are waiting for Yahoo to publish)
    "lq",    # latest quarter end found in the quarterly tier
    "pd",    # date of the last price bar
    "up",    # upside to the mean analyst target, %, computed from the day's price
    "vx",    # last day's volume / average of the 20 days before
    "tr",    # turnaround: 1 higher low after a downtrend, 2 also above the last swing high, 0 neither
]
COL = {c: i for i, c in enumerate(DAILY_COLS)}


def fname(sym):
    """File-name-safe form of a symbol. M&M becomes M_26M. Identical rule in public/v46.js."""
    return re.sub(r"[^A-Za-z0-9-]", lambda m: "_%02x" % ord(m.group()), str(sym).upper())


def ticker(sym):
    s = str(sym)
    return s if s.endswith((".NS", ".BO")) else s + ".NS"


def today_ist():
    forced = os.environ.get("DL_TODAY")
    if forced:
        return date.fromisoformat(forced)
    return datetime.now(timezone(timedelta(hours=5, minutes=30))).date()


def pdate(x):
    try:
        return date.fromisoformat(str(x)[:10])
    except Exception:
        return None


def dump_gz(obj, path):
    """Write compact JSON, gzip level 9, fixed timestamp. Skips the write when the bytes are unchanged."""
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, default=str).encode("utf-8")
    data = gzip.compress(raw, 9, mtime=0)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() == data:
        return len(data), len(raw)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)
    return len(data), len(raw)


def load_gz(path):
    try:
        return json.loads(gzip.decompress(Path(path).read_bytes()).decode("utf-8"))
    except Exception:
        return None


def shard(sym):
    """Folder for a stock's quarterly file: its first letter, '0-9' for digits, '_' for anything else.
    Identical rule in public/index.html (dqPath)."""
    c = fname(sym)[:1].upper()
    if c.isascii() and c.isalpha():
        return c
    return "0-9" if c.isdigit() else "_"


def qpath(sym):
    return QDIR / shard(sym) / (fname(sym) + ".bin")


def load_static(sym):
    p = qpath(sym)
    if not p.exists():                      # not yet moved into its folder (old flat layout)
        flat = QDIR / (fname(sym) + ".bin")
        if flat.exists():
            p = flat
    return load_gz(p)


def load_daily():
    d = load_gz(DAILY)
    return d if isinstance(d, dict) and isinstance(d.get("rows"), dict) else {"rows": {}, "cols": DAILY_COLS}


def daily_row(prev, sym):
    """One row of the previous daily table as a dict keyed by column name (columns can change between versions)."""
    cols, row = prev.get("cols") or DAILY_COLS, (prev.get("rows") or {}).get(sym)
    return dict(zip(cols, row)) if row else {}


def _read_json(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception:
        return default


def symbols():
    """Every listed stock: all of public/all.json plus universe.csv. Order kept, duplicates dropped."""
    out, seen = [], set()

    def add(s):
        s = str(s or "").strip().upper()
        if s and s not in seen:
            seen.add(s)
            out.append(s)

    for row in _read_json(PUB / "all.json", []):
        if row and row[0]:
            add(row[0])
    try:
        with open(os.environ.get("DL_UNIVERSE", ROOT / "universe.csv"), newline="", encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                add(r.get("symbol"))
    except Exception:
        pass
    return out


def names():
    out = {}
    for row in _read_json(PUB / "all.json", []):
        if row and row[0]:
            out[str(row[0]).upper()] = row[1] if len(row) > 1 else None
    return out


def boosted():
    """Stocks the portal leans on most (company-score list and best chart setups). Fetched first, refreshed first."""
    s = set()
    for x in (_read_json(PUB / "data.json", {}).get("stocks") or []):
        if x.get("symbol"):
            s.add(str(x["symbol"]).upper())
    for x in (_read_json(PUB / "reversals.json", {}).get("rows") or []):
        if x.get("g") in ("A", "B") and x.get("s"):
            s.add(str(x["s"]).upper())
    return s


def results_dates():
    """Symbol -> upcoming results date from public/calendar.json."""
    return {str(x.get("s", "")).upper(): x.get("d") for x in _read_json(PUB / "calendar.json", []) if x.get("s") and x.get("d")}


def ttm_eps(rec):
    """Sum of the last four quarterly diluted EPS values when they are four consecutive quarters, else Yahoo's trailing EPS."""
    q = [r for r in (rec.get("quarterly") or []) if r.get("epsDiluted") is not None]
    if len(q) >= 4:
        ds = [pdate(r.get("quarterEnd")) for r in q[:4]]
        if all(ds) and all(55 <= (ds[i] - ds[i + 1]).days <= 125 for i in range(3)) and (ds[0] - ds[3]).days <= 300:
            return round(sum(r["epsDiluted"] for r in q[:4]), 2)
    e = (rec.get("info") or {}).get("trailingEps")
    return e if isinstance(e, (int, float)) else None


def dividends_12m(rec, today):
    """Cash dividends per share with an ex-date in the 365 days before today."""
    tot = 0.0
    for d, a in (rec.get("corporate") or {}).get("dividends") or []:
        dd = pdate(d)
        if dd and 0 <= (today - dd).days <= 365:
            tot += float(a)
    return round(tot, 2)
