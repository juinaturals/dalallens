"""Stage 2: the point-in-time universe, from NSE's daily bhavcopy files. It includes stocks that were later delisted.

For each weekday in a date range it downloads the bhavcopy, keeps the EQ (equity) rows, and writes:
  history/bhav/<SYMBOL>.json.gz   { symbol, closes: [[date, close], ...] }  raw closes, not adjusted
  history/bhav_index.json         per symbol: first and last trading date, days traded, delisted flag,
                                  and possible corporate actions (one-day moves over 35%, to be checked)
Holidays return no file and are skipped. Failed days are listed, so the run can be repeated for them.
Usage: python3 scripts/bhav_universe.py 2016-01-01 2026-12-14
"""
import csv, datetime as dt, gzip, io, json, sys, time, zipfile
from pathlib import Path

NEW_FORMAT_FROM = dt.date(2024, 7, 8)   # NSE switched to the UDiff bhavcopy layout on this date (verify)
MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
DELIST_GAP_DAYS = 30                    # no trade for this long before the end date counts as delisted
SPLIT_MOVE = 0.35                       # one-day move that may be a split or bonus issue: flagged, not removed


def url_for(d: dt.date) -> str:
    if d >= NEW_FORMAT_FROM:
        return f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"
    m = MON[d.month - 1]
    return f"https://archives.nseindia.com/content/historical/EQUITIES/{d:%Y}/{m}/cm{d:%d}{m}{d:%Y}bhav.csv.zip"


def parse_csv(text: str) -> dict:
    """{symbol: close} for EQ rows. Reads the new (UDiff) and the old bhavcopy layouts, detected from the header."""
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        if "TckrSymb" in r:                                   # new layout
            if (r.get("SctySrs") or "").strip() == "EQ":
                out[r["TckrSymb"].strip()] = float(r["ClsPric"])
        elif "SYMBOL" in r:                                   # old layout
            if (r.get("SERIES") or "").strip() == "EQ":
                out[r["SYMBOL"].strip()] = float(r["CLOSE"])
    return out


def parse_bars(text: str) -> dict:
    """{symbol: [open, high, low, close, volume]} for EQ rows, both layouts."""
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        new = "TckrSymb" in r
        if (r.get("SctySrs" if new else "SERIES") or "").strip() != "EQ":
            continue
        keys = ("OpnPric", "HghPric", "LwPric", "ClsPric", "TtlTradgVol") if new else ("OPEN", "HIGH", "LOW", "CLOSE", "TOTTRDQTY")
        try:
            out[r["TckrSymb" if new else "SYMBOL"].strip()] = [float(r[k]) for k in keys]
        except (KeyError, TypeError, ValueError):
            pass
    return out


def parse_isin(text: str) -> dict:
    """{symbol: ISIN} for EQ rows, both layouts."""
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        new = "TckrSymb" in r
        if (r.get("SctySrs" if new else "SERIES") or "").strip() == "EQ" and (r.get("ISIN") or "").strip():
            out[r["TckrSymb" if new else "SYMBOL"].strip()] = r["ISIN"].strip()
    return out


def day_text(data: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return z.read(z.namelist()[0]).decode("utf-8", "replace")


def parse_day(data: bytes) -> dict:
    return parse_csv(day_text(data))


def make_session():
    import requests
    s = requests.Session()
    s.headers.update({"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                      "Accept": "*/*", "Accept-Language": "en-US,en;q=0.9"})
    s.get("https://www.nseindia.com", timeout=30)              # NSE expects the cookies from its homepage
    return s


def fetch_day(session, d: dt.date):
    r = session.get(url_for(d), timeout=30)
    if r.status_code == 404:
        return None                                            # holiday or no file
    r.raise_for_status()
    return r.content


def build(start: dt.date, end: dt.date, fetch, pause: float = 0.5, bars: dict = None, isins: dict = None):
    """Returns ({symbol: {date: close}}, [failed days])."""
    series, failed = {}, []
    d = start
    while d <= end:
        if d.weekday() < 5:
            try:
                data = fetch(d)
                if data:
                    if isins is not None:
                        isins.update(parse_isin(day_text(data)))
                    if bars is not None:
                        for sym, row in parse_bars(day_text(data)).items():
                            bars.setdefault(sym, {})[d.isoformat()] = row
                    for sym, close in parse_day(data).items():
                        series.setdefault(sym, {})[d.isoformat()] = close
            except Exception as e:
                print(f"{d}: {e}", file=sys.stderr)
                failed.append(d.isoformat())
            time.sleep(pause)
        d += dt.timedelta(days=1)
    return series, failed


def shard_of(name: str) -> str:
    """Folder for a file: first letter, "0-9" for digits, "_" for anything else. Same rule as fetch_history.mjs."""
    c = name[:1].upper()
    if c.isascii() and c.isalpha():
        return c
    return "0-9" if c.isdigit() else "_"


def write_outputs(series: dict, end: dt.date, out_dir: Path, bars: dict = None, isins: dict = None):
    (out_dir / "bhav").mkdir(parents=True, exist_ok=True)
    index = {}
    cutoff = (end - dt.timedelta(days=DELIST_GAP_DAYS)).isoformat()
    for sym, closes in series.items():
        ds = sorted(closes)
        flags = [b for a, b in zip(ds, ds[1:]) if closes[a] > 0 and abs(closes[b] / closes[a] - 1) > SPLIT_MOVE]
        rows = [[d, closes[d]] for d in ds]
        safe = "".join(c if c.isalnum() or c in "-_" else f"_{ord(c):x}" for c in sym)
        folder = out_dir / "bhav" / shard_of(safe)
        folder.mkdir(parents=True, exist_ok=True)
        with gzip.open(folder / f"{safe}.json.gz", "wt", encoding="utf-8") as f:
            rec = {"symbol": sym, "closes": rows}
            if bars and sym in bars:
                rec["bars"] = [[d] + bars[sym][d] for d in ds if d in bars[sym]]
            json.dump(rec, f)
        index[sym] = {"first": ds[0], "last": ds[-1], "days": len(ds), "delisted": ds[-1] < cutoff,
                      "possibleCorporateAction": flags, "isin": (isins or {}).get(sym, "")}
    (out_dir / "bhav_index.json").write_text(json.dumps({
        "end": end.isoformat(), "symbols": len(index),
        "delisted": sum(1 for v in index.values() if v["delisted"]),
        "caveat": "Raw closes, not adjusted for splits or bonus issues. Days in possibleCorporateAction need checking.",
        "index": index}, indent=1))
    return index


if __name__ == "__main__":
    start = dt.date.fromisoformat(sys.argv[1]); end = dt.date.fromisoformat(sys.argv[2])
    out = Path("history")
    session = make_session()
    bars, isins = {}, {}
    series, failed = build(start, end, lambda d: fetch_day(session, d), bars=bars, isins=isins)
    index = write_outputs(series, end, out, bars, isins)
    print(f"{len(index)} symbols, {sum(1 for v in index.values() if v['delisted'])} delisted, "
          f"{len(failed)} days failed: {failed[:20]}")
