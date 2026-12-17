"""Daily tier: one compressed table for every stock -> public/dd.bin (+ public/dm.json).

Per stock, every day:
  from price history (one batched download for all stocks): last close, 1-day change, 52-week high and low,
      1m / 6m / 1y returns, 50 and 200 day average position, RSI, average volume, volume surge, traded value
  computed from that day's close and the per-share figures saved in the quarterly tier (public/dq):
      PE (close / trailing 12-month EPS), PB (close / book value), market cap (close x shares),
      dividend yield (dividends with an ex-date in the last 12 months / close)
  from Yahoo, rotating inside a time budget (shortlist first, then the oldest): analyst targets, consensus, beta
  from public/calendar.json: the results date, remembered after it passes so the quarterly tier knows to refetch

So the daily file stays small (about 130 KB compressed for 2,648 stocks) and the heavy statements are never refetched until a company reports.

Usage: python scripts/fetch_daily.py [analyst_budget_minutes] [--workers N]
"""
import argparse
import json
import math
import os
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pandas as pd

import dlstore as S

try:
    import yfinance as yf
except Exception:
    yf = None

BATCH = 100


def num(x, d=2):
    try:
        x = float(x)
        return None if math.isnan(x) or math.isinf(x) else round(x, d)
    except (TypeError, ValueError):
        return None


def rsi14(close):
    d = close.diff()
    up, dn = d.clip(lower=0), -d.clip(upper=0)
    ru, rd = up.ewm(alpha=1 / 14, adjust=False).mean(), dn.ewm(alpha=1 / 14, adjust=False).mean()
    return 100 - 100 / (1 + ru / rd.replace(0, float("nan")))


def field(df, name, tk):
    """Column of one field for one ticker from a yfinance download, whatever the column layout."""
    try:
        if isinstance(df.columns, pd.MultiIndex):
            lv0 = list(df.columns.get_level_values(0))
            sub = df[name] if name in lv0 else df.xs(name, axis=1, level=1)
            if isinstance(sub, pd.DataFrame):
                return sub[tk].dropna() if tk in sub.columns else None
            return sub.dropna()
        return df[name].dropna() if name in df else None
    except Exception:
        return None


def turn_stage(c, h, l, span=5):
    """Trend turn from swing highs and lows over 130 days.
    1 lower highs and lows, but no new low for 10 days (bottoming)
    2 higher low after a lower high
    3 higher low, and close above the last lower high
    4 higher high and higher low after a lower high (new uptrend)
    0 none of these."""
    cl = [float(x) for x in c.iloc[-130:]]
    hs, ls = [float(x) for x in h.iloc[-130:]], [float(x) for x in l.iloc[-130:]]
    def pivots(a, pick):
        return [a[i] for i in range(span, len(a) - span) if a[i] == pick(a[i - span:i + span + 1]) and a[i] != a[i - 1]]
    top, low = pivots(hs, max), pivots(ls, min)
    if len(top) < 2 or len(low) < 2:
        return 0
    if len(top) > 2 and top[-2] < top[-3] and top[-1] > top[-2] and low[-1] > low[-2] and cl[-1] > low[-1]:
        return 4
    if top[-1] >= top[-2]:
        return 0
    if low[-1] > low[-2] and min(ls[-span:]) > low[-2]:
        return 3 if cl[-1] > top[-1] else 2
    if low[-1] < low[-2] and min(ls[-10:]) > min(ls[-40:]) and cl[-1] > cl[-10]:
        return 1
    return 0


def price_stats(c, h, l, v):
    """Everything computable from a price history. c, h, l, v are pandas Series on the same dates."""
    if c is None or len(c) < 2:
        return None
    n = len(c)
    px = float(c.iloc[-1])
    last = c.iloc[-250:]
    hi = float(h.iloc[-250:].max()) if h is not None and len(h) else float(last.max())
    lo = float(l.iloc[-250:].min()) if l is not None and len(l) else float(last.min())
    out = {
        "px": num(px), "chg": num((px / float(c.iloc[-2]) - 1) * 100),
        "hi52": num(hi), "lo52": num(lo),
        "r1m": num((px / float(c.iloc[-22]) - 1) * 100, 1) if n > 22 else None,
        "r6m": num((px / float(c.iloc[-127]) - 1) * 100, 1) if n > 127 else None,
        "r1y": num((px / float(c.iloc[0]) - 1) * 100, 1) if n >= 240 else None,
        "a50": int(px > float(c.iloc[-50:].mean())) if n >= 50 else None,
        "a200": int(px > float(c.iloc[-200:].mean())) if n >= 200 else None,
        "rsi": num(rsi14(c).iloc[-1], 0) if n >= 30 else None,
        "pd": c.index[-1].strftime("%Y-%m-%d"),
    }
    if n > 127:
        sd = float(c.iloc[-121:].pct_change().iloc[1:].std(ddof=0))
        if sd > 0:
            out["sm"] = num((px / float(c.iloc[-127]) - 1) / sd, 2)
    if h is not None and l is not None and n >= 130:
        out["tr"] = turn_stage(c, h, l)
    if v is not None and len(v) >= 21:
        base = float(v.iloc[-21:-1].mean())
        if base > 0:
            out["vx"] = num(float(v.iloc[-1]) / base, 1)
    if v is not None and len(v) >= 20:
        v = v.reindex(c.index).fillna(0)
        out["vol"] = int(v.iloc[-20:].mean())
        m50 = float(v.iloc[-50:].mean())
        out["vsr"] = num(float(v.iloc[-5:].mean()) / m50) if m50 else None
        out["tov"] = num(float((c.iloc[-20:] * v.iloc[-20:]).mean()) / 1e7, 2)
    return out


def valuation(px, rec, today):
    """PE, PB, market cap, dividend yield from today's close and the saved per-share figures."""
    out = {}
    if not rec or rec.get("status") != "ok" or not px:
        return out
    info = rec.get("info") or {}
    eps = S.ttm_eps(rec)
    out["pe"] = num(px / eps, 1) if eps and eps > 0 else None
    bv = info.get("bookValue")
    out["pb"] = num(px / bv, 2) if isinstance(bv, (int, float)) and bv > 0 else None
    sh, mc, ref = info.get("sharesOutstanding"), info.get("marketCap"), info.get("currentPrice") or info.get("regularMarketPrice")
    if sh:
        out["mc"] = num(px * sh / 1e7, 0)
    elif mc and ref:
        out["mc"] = num(mc * (px / ref) / 1e7, 0)
    elif mc:
        out["mc"] = num(mc / 1e7, 0)
    d12 = S.dividends_12m(rec, today)
    out["dy"] = num(d12 / px * 100, 2) if d12 else (0 if (rec.get("corporate") or {}).get("listed") else None)
    return out


def download_prices(syms):
    """{symbol: stats} for every stock. One download per 100 stocks."""
    out = {}
    for i in range(0, len(syms), BATCH):
        part = syms[i:i + BATCH]
        tks = {s: S.ticker(s) for s in part}
        try:
            df = yf.download(list(tks.values()), period="1y", interval="1d", auto_adjust=False, actions=False,
                             progress=False, group_by="column", threads=True)
        except Exception as e:
            print("batch", i, "failed:", str(e)[:100])
            continue
        if df is None or df.empty:
            continue
        for s, tk in tks.items():
            try:
                st = price_stats(field(df, "Close", tk), field(df, "High", tk), field(df, "Low", tk), field(df, "Volume", tk))
                if st:
                    out[s] = st
            except Exception:
                pass
        print(f"  prices {min(i + BATCH, len(syms))}/{len(syms)}", flush=True)
    return out


def fetch_analyst(sym):
    t = yf.Ticker(S.ticker(sym))
    info = t.info or {}
    got = {
        "tp": num(info.get("targetMeanPrice")), "tl": num(info.get("targetLowPrice")), "th": num(info.get("targetHighPrice")),
        "na": info.get("numberOfAnalystOpinions"), "rec": info.get("recommendationKey"), "beta": num(info.get("beta")),
    }
    if got["rec"] == "none":
        got["rec"] = None
    return got


def refresh_analyst(order, budget_s, workers, rows):
    """Refresh analyst columns in `rows` (dict by symbol) for as many stocks as the budget allows, in the order given."""
    start, lock, it = time.time(), threading.Lock(), iter(order)
    stats = {"ok": 0, "err": 0}

    def worker():
        while True:
            with lock:
                if time.time() - start > budget_s:
                    return
                sym = next(it, None)
            if sym is None:
                return
            try:
                got = fetch_analyst(sym)
                with lock:
                    rows[sym].update(got)
                    rows[sym]["an"] = S.today_ist().isoformat()
                    stats["ok"] += 1
            except Exception:
                with lock:
                    stats["err"] += 1
            time.sleep(0.2 + random.random() * 0.2)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for _ in range(workers):
            ex.submit(worker)
    return stats


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("analyst_budget", nargs="?", type=float, default=12, help="minutes for the analyst rotation")
    ap.add_argument("--workers", type=int, default=int(os.environ.get("DL_WORKERS", 4)))
    a = ap.parse_args(argv)
    today = S.today_ist()
    syms = S.symbols()
    if not syms:
        sys.exit("No symbols (public/all.json missing).")
    prev = S.load_daily()
    prices = download_prices(syms)
    if not prices:
        sys.exit("No prices downloaded; leaving the existing daily table untouched.")
    cal = S.results_dates()
    rows, counts = {}, {"ok": 0, "nodata": 0, "pending": 0}
    for sym in syms:
        old = S.daily_row(prev, sym)
        rec = S.load_static(sym)
        r = {c: old.get(c) for c in S.DAILY_COLS}          # carry the slow columns forward
        st = prices.get(sym)
        if st:
            r.update(st)
        elif not old:
            continue                                       # no price now and none before: not a tradable stock
        status = (rec or {}).get("status") or "pending"
        r["st"] = status
        counts[status if status in counts else "pending"] += 1
        r["qf"] = (rec or {}).get("fetched", "")[:10] or None
        r["lq"] = (rec or {}).get("latestQ")
        v = valuation(r.get("px"), rec, today)
        for k in ("pe", "pb", "mc", "dy"):
            r[k] = v.get(k)
        # results date: the upcoming one, or the recent one kept for 12 days after it passes
        nr = cal.get(sym) or old.get("nr")
        nrd = S.pdate(nr)
        r["nr"] = nr if nrd and nrd >= today - timedelta(days=12) else None
        if rec and rec.get("status") == "ok":              # first-time analyst columns come from the saved info block
            i = rec.get("info") or {}
            if r.get("an") is None:
                r.update({"tp": num(i.get("targetMeanPrice")), "tl": num(i.get("targetLowPrice")), "th": num(i.get("targetHighPrice")),
                          "na": i.get("numberOfAnalystOpinions"), "rec": i.get("recommendationKey"), "beta": num(i.get("beta")),
                          "an": (rec.get("fetched") or "")[:10] or None})
        rows[sym] = r

    # Analyst rotation: shortlist first, then stocks whose analyst data is oldest
    boost = S.boosted()
    order = sorted((s for s in rows if rows[s]["st"] == "ok"), key=lambda s: (0 if s in boost else 1, rows[s].get("an") or ""))
    ast = refresh_analyst(order, a.analyst_budget * 60, max(1, a.workers), rows) if a.analyst_budget > 0 and yf else {"ok": 0, "err": 0}

    for r in rows.values():                                 # upside to the mean target, computed from today's price
        r["up"] = num((r["tp"] / r["px"] - 1) * 100, 1) if r.get("tp") and r.get("px") else None
    cols = S.DAILY_COLS
    asof = max((r["pd"] for r in rows.values() if r.get("pd")), default=today.isoformat())
    payload = {
        "v": S.SCHEMA, "asOf": asof, "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "cols": cols, "meta": {"stocks": len(rows), **counts},
        "rows": {s: [r.get(c) for c in cols] for s, r in rows.items()},
    }
    b, raw = S.dump_gz(payload, S.DAILY)
    S.MANIFEST.write_text(json.dumps({
        "v": S.SCHEMA, "asOf": asof, "updated": payload["updated"], "stocks": len(rows), "details": counts,
        "dailyBytes": b, "analystRefreshed": ast["ok"],
    }, separators=(",", ":")), encoding="utf-8")
    print(f"Daily table: {len(rows)} stocks, {b / 1e3:.0f} KB compressed ({raw / 1e3:.0f} KB raw). "
          f"Details present {counts['ok']}, no data {counts['nodata']}, pending {counts['pending']}. Analyst refreshed for {ast['ok']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
