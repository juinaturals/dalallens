"""Fetch NSE data via yfinance, compute metrics, scores and signals, write docs/data.json."""
import csv, json, math, os, sys, time
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("DATA_FILE", ROOT / "public" / "data.json"))
HIST_DAYS = 250

# Full-universe options (all default to the old behaviour: universe.csv, one shard, no sample).
UNIVERSE_SOURCE = os.environ.get("UNIVERSE", "csv").strip().lower()
SHARD_INDEX = int(os.environ.get("SHARD_INDEX", "0") or 0)
SHARD_COUNT = int(os.environ.get("SHARD_COUNT", "1") or 1)
SAMPLE = int(os.environ.get("SAMPLE", "0") or 0)


def universe_rows(source=None, index=None, count=None, sample=None, csv_path=None, all_path=None):
    """The stocks this run scores. csv = universe.csv (36 today). all = public/all.json (listed NSE, no .BO).
    Shards split the list by position (row i goes to shard i % count). sample keeps the first N per shard."""
    source = (source or UNIVERSE_SOURCE).lower()
    index = SHARD_INDEX if index is None else index
    count = SHARD_COUNT if count is None else count
    sample = SAMPLE if sample is None else sample
    if count < 1 or not (0 <= index < count):
        raise ValueError("bad shard: index %s of %s" % (index, count))
    if source == "all":
        raw = json.loads(Path(all_path or ROOT / "public" / "all.json").read_text(encoding="utf-8"))
        rows, seen = [], set()
        for r in raw:
            sym = str(r[0]).strip().upper() if r else ""
            if not sym or sym.endswith(".BO") or sym in seen:
                continue
            seen.add(sym)
            rows.append({"symbol": sym, "name": str(r[1]).strip() if len(r) > 1 else sym, "sector": ""})
    elif source == "csv":
        with open(csv_path or ROOT / "universe.csv", newline="", encoding="utf-8") as fh:
            rows = list(csv.DictReader(fh))
    else:
        raise ValueError("UNIVERSE must be csv or all")
    rows = [r for i, r in enumerate(rows) if i % count == index]
    if sample:
        rows = rows[:sample]
    return rows


def num(x, d=2):
    try:
        x = float(x)
        return None if math.isnan(x) or math.isinf(x) else round(x, d)
    except (TypeError, ValueError):
        return None


def sc(x, lo, hi):
    """Scale x to 0-100 between lo and hi. Missing data gets a neutral 40."""
    if x is None:
        return 40
    return round(max(0, min(1, (x - lo) / (hi - lo))) * 100)


def rsi(close, n=14):
    d = close.diff()
    up, dn = d.clip(lower=0), -d.clip(upper=0)
    ru = up.ewm(alpha=1 / n, adjust=False).mean()
    rd = dn.ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + ru / rd.replace(0, float("nan")))


def growth(series, lag):
    """Growth of latest value vs value `lag` quarters back (series newest first)."""
    s = [v for v in series if v is not None and not math.isnan(v)]
    if len(s) > lag and s[lag] > 0:
        return (s[0] / s[lag] - 1) * 100
    return None


def quarterly(t, row):
    try:
        q = t.quarterly_income_stmt
        if q is None or q.empty or row not in q.index:
            return []
        q = q.loc[row].sort_index(ascending=False)
        return [float(v) if pd.notna(v) else None for v in q.values]
    except Exception:
        return []


def analyse(sym, name, sector, nifty_ret6m):
    t = yf.Ticker(sym + ".NS")
    h = t.history(period="2y", auto_adjust=True)
    if len(h) < 120:
        return None
    c, v = h["Close"], h["Volume"]
    d50, d200 = c.rolling(50).mean(), c.rolling(200).mean()
    r = rsi(c)
    price = float(c.iloc[-1])
    hi52, lo52 = float(c[-250:].max()), float(c[-250:].min())
    ret6m = (price / float(c.iloc[-126]) - 1) * 100 if len(c) > 126 else None
    vol_surge = float(v[-5:].mean() / v[-50:].mean()) if v[-50:].mean() else None
    chg1d = (price / float(c.iloc[-2]) - 1) * 100

    try:
        info = t.info or {}
    except Exception:
        info = {}

    name = name or info.get("shortName") or sym
    sector = sector or info.get("sector") or "Other"
    rev, ni = quarterly(t, "Total Revenue"), quarterly(t, "Net Income")
    sg = growth(rev, 4)
    pg = growth(ni, 4)
    qq = growth(ni, 1)
    if sg is None and info.get("revenueGrowth") is not None:
        sg = info["revenueGrowth"] * 100
    if pg is None and info.get("earningsQuarterlyGrowth") is not None:
        pg = info["earningsQuarterlyGrowth"] * 100

    roe = info.get("returnOnEquity")
    roe = roe * 100 if roe is not None else None
    de = info.get("debtToEquity")
    de = de / 100 if de is not None else None  # yfinance reports percent
    pe = info.get("trailingPE")
    promoter = info.get("heldPercentInsiders")
    promoter = promoter * 100 if promoter is not None else None

    from_high = (price / hi52 - 1) * 100
    from_low = (price / lo52 - 1) * 100
    above200 = bool(pd.notna(d200.iloc[-1]) and price > d200.iloc[-1])
    rs_now = float(r.iloc[-1])
    rel = (ret6m - nifty_ret6m) if (ret6m is not None and nifty_ret6m is not None) else None

    is_fin = (sector or "") in ("Banks", "NBFC", "Financials", "Financial Services", "Insurance") or "financ" in str(info.get("sector", "")).lower()
    if is_fin:  # banks and NBFCs run on borrowed money by design: judge on ROE, not Debt/Equity
        quality = round(0.8 * sc(roe, 8, 20) + 0.2 * sc(promoter, 20, 65))
    else:
        quality = round(0.4 * sc(roe, 5, 25) + 0.4 * sc(-de if de is not None else None, -2, 0) + 0.2 * sc(promoter, 20, 65))
    growth_s = round(0.5 * sc(sg, -5, 25) + 0.5 * sc(pg, -10, 40))
    value = sc(-pe, -50, -10) if (pe is not None and pe > 0) else 30
    momentum = round(0.3 * (100 if above200 else 0) + 0.25 * sc(rs_now, 40, 65)
                     + 0.2 * sc(rel, -10, 25) + 0.25 * sc(from_high, -40, 0))
    total = round(0.3 * quality + 0.3 * growth_s + 0.2 * value + 0.2 * momentum)

    signals = []
    if sg is not None and pg is not None and sg >= 15 and pg >= 20 and (qq is None or qq > 0):
        signals.append("result_performer")
    if from_high <= -35 and (qq or 0) > 0 and rs_now >= 40 and price > float(d50.iloc[-1]):
        signals.append("rebound")
    higher_low = float(c[-20:].min()) > float(c[-60:-20].min())
    if from_low <= 15 and 30 <= rs_now <= 55 and higher_low:
        signals.append("bottoming")
    if price >= 0.97 * hi52 and (vol_surge or 0) >= 1.3:
        signals.append("breakout")
    cross = (d50 > d200).astype(int).diff()
    if bool(d50.iloc[-1] > d200.iloc[-1]) and (cross[-15:] == 1).any():
        signals.append("golden_cross")
    if (pg is not None and pg <= -25) or (not is_fin and de is not None and de > 1.5 and (qq or 0) < 0):
        signals.append("red_flag")

    tail = slice(-HIST_DAYS, None)
    return {
        "symbol": sym, "name": name, "sector": sector,
        "price": num(price), "chg1d": num(chg1d), "high52": num(hi52), "low52": num(lo52),
        "fromHigh": num(from_high, 1), "fromLow": num(from_low, 1),
        "pe": num(pe, 1), "roe": num(roe, 1), "de": num(de), "promoter": num(promoter, 1),
        "salesGrowth": num(sg, 1), "profitGrowth": num(pg, 1), "profitQoQ": num(qq, 1),
        "rsi": num(rs_now, 0), "above200": above200, "volSurge": num(vol_surge),
        "ret6m": num(ret6m, 1), "relStrength": num(rel, 1),
        "mcap": info.get("marketCap"),
        "scores": {"quality": quality, "growth": growth_s, "value": value, "momentum": momentum, "total": total},
        "signals": signals,
        "hist": {
            "c": [num(x) for x in c[tail]],
            "d50": [num(x) for x in d50[tail]],
            "d200": [num(x) for x in d200[tail]],
        },
    }


def nifty_6m():
    nifty = yf.Ticker("^NSEI").history(period="1y")["Close"]
    return (float(nifty.iloc[-1]) / float(nifty.iloc[-126]) - 1) * 100 if len(nifty) > 126 else None


def main():
    nifty_ret6m = nifty_6m()

    stocks, failed = [], []
    rows = universe_rows()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if UNIVERSE_SOURCE == "csv" and SHARD_COUNT == 1 and not SAMPLE:
        (OUT.parent / "universe.json").write_text(json.dumps([{k: r[k].strip() for k in ("symbol", "name", "sector")} for r in rows], separators=(",", ":")), encoding="utf-8")
    for i, row in enumerate(rows, 1):
        sym = row["symbol"].strip()
        try:
            out = analyse(sym, row["name"].strip(), row["sector"].strip(), nifty_ret6m)
            if out:
                stocks.append(out)
            else:
                failed.append(sym)
        except Exception as e:
            failed.append(sym)
            print(f"[{i}/{len(rows)}] {sym} failed: {e}", file=sys.stderr)
        else:
            if out:
                print(f"[{i}/{len(rows)}] {sym} ok")
            else:
                print(f"[{i}/{len(rows)}] {sym} no usable history (under 120 days)")
        time.sleep(0.6)  # be gentle with the data source

    if not stocks:
        sys.exit("No data fetched; leaving existing data.json untouched.")
    payload = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "niftyRet6m": num(nifty_ret6m, 1),
        "failed": failed,
        "stocks": stocks,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(stocks)} stocks, {len(failed)} failed")


if __name__ == "__main__":
    main()
