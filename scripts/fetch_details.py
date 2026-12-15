"""Quarterly tier: full company details for EVERY listed stock -> public/dq/SYMBOL.bin (gzip JSON).

What it holds per stock: profile, quarterly results (up to 12 quarters with YoY and QoQ), annual income statement,
balance sheet and cash flow, ratios Yahoo reports, every dividend and split since listing, holders.
These change when a company reports, so a stock is fetched again only when it is due:

  priority 0  never fetched (first full load; resumable, runs over as many nights as it needs)
  priority 1  results date has passed (calendar.json or the date we remembered) and the file predates it.
              If Yahoo has not published the new quarter yet it is retried daily for up to 12 days.
  priority 2  safety nets: the latest quarter we hold is older than SEBI's deadline allows (checked weekly),
              the file has no quarters at all (monthly), or it is more than 100 days old
  priority 3  Yahoo returned nothing last time (retried after 3, then 14, then 30 days)

Everything else is skipped, so a normal night fetches only the companies that reported.
Every value is a number, text, a list or absent. Nothing is estimated here.

Usage: python scripts/fetch_details.py [budget_minutes] [--workers N] [--limit N] [--force SYM,SYM] [--all]
"""
import argparse
import math
import os
import random
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import dlstore as S

try:
    import yfinance as yf
except Exception:  # lets the tests inject a stand-in
    yf = None

INFO_FIELDS = [
    "shortName", "longName", "sector", "industry", "exchange", "currency", "financialCurrency",
    "website", "fullTimeEmployees", "city", "state", "country",
    "marketCap", "enterpriseValue", "sharesOutstanding", "floatShares", "currentPrice", "regularMarketPrice",
    "trailingPE", "forwardPE", "priceToBook", "priceToSalesTrailing12Months", "enterpriseToEbitda", "enterpriseToRevenue",
    "pegRatio", "trailingEps", "forwardEps", "bookValue",
    "dividendRate", "dividendYield", "fiveYearAvgDividendYield", "payoutRatio", "lastDividendValue", "lastDividendDate", "exDividendDate",
    "beta", "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "averageVolume10days",
    "profitMargins", "operatingMargins", "grossMargins", "ebitdaMargins", "returnOnEquity", "returnOnAssets",
    "debtToEquity", "currentRatio", "quickRatio", "totalCash", "totalDebt", "freeCashflow", "operatingCashflow",
    "totalRevenue", "revenueGrowth", "earningsGrowth", "earningsQuarterlyGrowth",
    "heldPercentInsiders", "heldPercentInstitutions",
    "targetMeanPrice", "targetHighPrice", "targetLowPrice", "numberOfAnalystOpinions", "recommendationKey",
    "trailingPegRatio", "auditRisk", "boardRisk", "compensationRisk", "shareHolderRightsRisk", "overallRisk",
    "netIncomeToCommon", "ebitda", "grossProfits", "revenuePerShare", "earningsQuarterlyGrowth",
]

# Annual rows (label candidates in Yahoo's statements). Money is converted to crore (1 crore = 10 million).
ANNUAL_ROWS = {
    "income": {
        "revenue": ["Total Revenue", "Operating Revenue"],
        "grossProfit": ["Gross Profit"],
        "totalExpenses": ["Total Expenses"],
        "operatingIncome": ["Operating Income"],
        "ebitda": ["EBITDA", "Normalized EBITDA"],
        "interestExpense": ["Interest Expense", "Interest Expense Non Operating"],
        "pretaxIncome": ["Pretax Income"],
        "taxProvision": ["Tax Provision"],
        "netIncome": ["Net Income", "Net Income Common Stockholders"],
        "epsDiluted": ["Diluted EPS"],
        "epsBasic": ["Basic EPS"],
    },
    "balance": {
        "totalAssets": ["Total Assets"],
        "currentAssets": ["Current Assets"],
        "totalLiabilities": ["Total Liabilities Net Minority Interest"],
        "currentLiabilities": ["Current Liabilities"],
        "totalDebt": ["Total Debt"],
        "equity": ["Stockholders Equity", "Common Stock Equity"],
        "cash": ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"],
        "receivables": ["Accounts Receivable", "Receivables"],
        "inventory": ["Inventory"],
        "netPPE": ["Net PPE"],
        "retainedEarnings": ["Retained Earnings"],
    },
    "cashflow": {
        "operatingCashFlow": ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"],
        "investingCashFlow": ["Investing Cash Flow", "Cash Flow From Continuing Investing Activities"],
        "financingCashFlow": ["Financing Cash Flow", "Cash Flow From Continuing Financing Activities"],
        "capex": ["Capital Expenditure"],
        "freeCashFlow": ["Free Cash Flow"],
        "dividendsPaid": ["Cash Dividends Paid Common Stock", "Cash Dividends Paid", "Common Stock Dividend Paid"],
    },
}
QUARTER_ROWS = {
    "income": {
        "ebit": ["EBIT"],
        "netInterestIncome": ["Net Interest Income"],
        "operatingExpense": ["Operating Expense", "Total Operating Expenses"],
        "dilutedShares": ["Diluted Average Shares"],
        "basicShares": ["Basic Average Shares"],
        "revenue": ["Total Revenue", "Operating Revenue"],
        "grossProfit": ["Gross Profit"],
        "totalExpenses": ["Total Expenses"],
        "operatingIncome": ["Operating Income"],
        "ebitda": ["EBITDA", "Normalized EBITDA"],
        "interestExpense": ["Interest Expense", "Interest Expense Non Operating"],
        "pretaxIncome": ["Pretax Income"],
        "taxProvision": ["Tax Provision"],
        "netIncome": ["Net Income", "Net Income Common Stockholders"],
        "epsDiluted": ["Diluted EPS"],
        "epsBasic": ["Basic EPS"],
    },
    "balance": {
        "totalDebt": ["Total Debt"],
        "equity": ["Stockholders Equity", "Common Stock Equity"],
        "cash": ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"],
    },
    "cashflow": {
        "operatingCashFlow": ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"],
        "freeCashFlow": ["Free Cash Flow"],
    },
}
EPS_KEYS = {"epsDiluted", "epsBasic"}
SHARE_KEYS = {"dilutedShares", "basicShares"}   # stored in crore shares (1 crore = 10 million)
RATE_RE = re.compile(r"429|too many requests|rate.?limit", re.I)


class RateLimited(Exception):
    pass


def clean(x):
    """numpy/pandas values to plain JSON values. NaN and inf become None."""
    if x is None:
        return None
    try:
        if hasattr(x, "item"):
            x = x.item()
    except Exception:
        pass
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    if isinstance(x, (int, float, str, bool)):
        return x
    return str(x)


def info_block(info):
    return {k: clean(info.get(k)) for k in INFO_FIELDS if info.get(k) is not None}


def statement(df, rows, periods=4):
    out = {}
    if df is None or getattr(df, "empty", True):
        return out
    cols = list(df.columns)[:periods]
    labels = set(map(str, df.index))
    for key, candidates in rows.items():
        label = next((c for c in candidates if c in labels), None)
        if label is None:
            continue
        series = {}
        for col in cols:
            try:
                v = clean(df.loc[label, col])
            except Exception:
                v = None
            if v is None:
                continue
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                v = round(v, 2) if key in EPS_KEYS else round(v / 1e7, 4 if key in SHARE_KEYS else 2)
            series[str(col)[:10]] = v
        if series:
            out[key] = series
    return out


def quarterly_block(t, financial=False):
    """Up to 12 quarters, newest first, with YoY and QoQ where the earlier quarter exists."""
    parts = {}
    for stmt, attr in (("income", "quarterly_financials"), ("balance", "quarterly_balance_sheet"), ("cashflow", "quarterly_cashflow")):
        try:
            parts[stmt] = statement(getattr(t, attr, None), QUARTER_ROWS[stmt], periods=12)
        except Exception as e:
            if RATE_RE.search(str(e)):
                raise RateLimited(str(e))
            parts[stmt] = {}
    dates = sorted({d for stmt in parts.values() for m in stmt.values() for d in m}, reverse=True)[:12]
    rows = []
    for d in dates:
        r = {"quarterEnd": d}
        for stmt in parts.values():
            for k, series in stmt.items():
                if d in series:
                    r[k] = series[d]
        # EPS: Yahoo often omits it for Indian companies. Net profit / average shares is the same arithmetic, marked derived.
        if r.get("epsDiluted") is None and r.get("epsBasic") is None:
            sh = r.get("dilutedShares") or r.get("basicShares")
            if sh and r.get("netIncome") is not None:
                r["epsDiluted"] = round(r["netIncome"] / sh, 2)
                r["epsDerived"] = True
        # Operating profit: Yahoo's own line, else EBIT for non-financial companies (banks and NBFCs have no meaningful one).
        if r.get("operatingIncome") is None and r.get("ebit") is not None and not financial:
            r["operatingIncome"] = r["ebit"]
            r["opDerived"] = True
        rev, op = r.get("revenue"), r.get("operatingIncome")
        r["opm"] = round(op / rev * 100, 1) if rev and op is not None else None
        rows.append(r)
    for r in rows:
        me = S.pdate(r["quarterEnd"])
        r["revYoY"] = r["profitYoY"] = None
        if not me:
            continue
        for o in rows:
            od = S.pdate(o["quarterEnd"])
            if od and 335 <= (me - od).days <= 395:
                if r.get("revenue") and o.get("revenue"):
                    r["revYoY"] = round((r["revenue"] / o["revenue"] - 1) * 100, 1)
                if r.get("netIncome") is not None and o.get("netIncome"):
                    r["profitYoY"] = round((r["netIncome"] - o["netIncome"]) / abs(o["netIncome"]) * 100, 1)
    for i, r in enumerate(rows):
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        r["profitQoQ"] = (round((r["netIncome"] - nxt["netIncome"]) / abs(nxt["netIncome"]) * 100, 1)
                          if nxt and r.get("netIncome") is not None and nxt.get("netIncome") else None)
    return rows


def keep_history(rec, old):
    """Yahoo returns only about 5 quarters. Keep older saved ones so YoY fills in over time."""
    new = rec.get("quarterly") or []
    have = {r["quarterEnd"] for r in new}
    rows = new + [r for r in ((old or {}).get("quarterly") or []) if r["quarterEnd"] not in have]
    rows.sort(key=lambda r: r["quarterEnd"], reverse=True)
    rows = rows[:12]
    for r in rows:
        me = S.pdate(r["quarterEnd"])
        for o in rows:
            od = S.pdate(o["quarterEnd"])
            if me and od and 335 <= (me - od).days <= 395:
                if r.get("revenue") and o.get("revenue"):
                    r["revYoY"] = round((r["revenue"] / o["revenue"] - 1) * 100, 1)
                if r.get("netIncome") is not None and o.get("netIncome"):
                    r["profitYoY"] = round((r["netIncome"] - o["netIncome"]) / abs(o["netIncome"]) * 100, 1)
    if rows:
        rec["quarterly"] = rows


def actions_block(t):
    """Dividends, splits and listing date from ONE full-history request. Dividends and splits are [date, value] pairs."""
    out = {"dividends": [], "dividendsByYear": {}, "splits": [], "listed": None}
    h = None
    try:
        h = t.history(period="max", interval="1d", auto_adjust=False, actions=True)
    except Exception as e:
        if RATE_RE.search(str(e)):
            raise RateLimited(str(e))
    if h is None or not len(h):
        return out
    try:
        out["listed"] = h.index[0].strftime("%Y-%m-%d")
        if "Dividends" in h:
            by = {}
            for d, a in h["Dividends"][h["Dividends"] > 0].items():
                out["dividends"].append([d.strftime("%Y-%m-%d"), round(float(a), 2)])
                by[d.year] = by.get(d.year, 0.0) + float(a)
            out["dividends"] = out["dividends"][-400:]
            out["dividendsByYear"] = {str(y): round(v, 2) for y, v in sorted(by.items())}
        if "Stock Splits" in h:
            for d, r in h["Stock Splits"][h["Stock Splits"] > 0].items():
                out["splits"].append([d.strftime("%Y-%m-%d"), round(float(r), 4)])
    except Exception:
        pass
    return out


def holders_block(t):
    out = {"major": None, "institutional": None}
    try:
        mh = t.major_holders
        if mh is not None and not mh.empty:
            out["major"] = [[str(clean(x)) for x in mh.iloc[i].tolist()] for i in range(len(mh))]
    except Exception as e:
        if RATE_RE.search(str(e)):
            raise RateLimited(str(e))
    try:
        ih = t.institutional_holders
        if ih is not None and not ih.empty:
            out["institutional"] = [{
                "holder": str(r.get("Holder", "")),
                "shares": int(r.get("Shares", 0) or 0),
                "pctOut": round(float(r.get("% Out", 0) or 0) * 100, 2),
                "reported": str(r.get("Date Reported", ""))[:10],
                "valueCr": round(float(r.get("Value", 0) or 0) / 1e7, 2),
            } for _, r in ih.head(10).iterrows()]
    except Exception as e:
        if RATE_RE.search(str(e)):
            raise RateLimited(str(e))
    return out


def fetch_one(sym):
    t = yf.Ticker(S.ticker(sym))
    try:
        info = t.info or {}
    except Exception as e:
        if RATE_RE.search(str(e)):
            raise RateLimited(str(e))
        info = {}
    annual = {}
    for stmt, attr in (("income", "financials"), ("balance", "balance_sheet"), ("cashflow", "cashflow")):
        try:
            annual[stmt] = statement(getattr(t, attr, None), ANNUAL_ROWS[stmt], periods=5)
        except Exception as e:
            if RATE_RE.search(str(e)):
                raise RateLimited(str(e))
            annual[stmt] = {}
    quarterly = quarterly_block(t, "financ" in str(info.get("sector", "")).lower())
    corp = actions_block(t)
    hold = holders_block(t)
    rec = {
        "v": S.SCHEMA, "symbol": sym, "status": "ok",
        "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "currency": info.get("financialCurrency") or "INR",
        "info": info_block(info),
        "quarterly": quarterly,
        "latestQ": quarterly[0]["quarterEnd"] if quarterly else None,
        "annual": annual,
        "corporate": corp,
        "holders": hold,
        "longBusinessSummary": (info.get("longBusinessSummary") or "")[:900] or None,
    }
    found = len(rec["info"]) + sum(len(v) for v in annual.values()) + (1 if quarterly else 0) + (1 if corp["dividends"] else 0) + (1 if corp["splits"] else 0)
    total = len(INFO_FIELDS) + sum(len(v) for v in ANNUAL_ROWS.values()) + 2
    rec["coverage"] = {"found": found, "of": total}
    return rec


def stub(sym, prev):
    misses = (prev.get("misses", 0) if prev and prev.get("status") == "nodata" else 0) + 1
    return {"v": S.SCHEMA, "symbol": sym, "status": "nodata", "misses": misses,
            "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "reason": "Yahoo Finance returned no company data for this stock."}


def quarter_end_on_or_before(d):
    for y, m, day in ((d.year, 12, 31), (d.year, 9, 30), (d.year, 6, 30), (d.year, 3, 31), (d.year - 1, 12, 31)):
        q = date(y, m, day)
        if q <= d:
            return q
    return d


def priority(rec, nr, today):
    """Return a priority (lower is more urgent) when the stock is due, otherwise None."""
    if rec is None:
        return 0
    fetched = S.pdate(rec.get("fetched")) or date(2000, 1, 1)
    age = (today - fetched).days
    if rec.get("status") == "nodata":
        wait = (3, 14, 30)[min(max(rec.get("misses", 1), 1), 3) - 1]
        return 3 if age >= wait else None
    nrd = S.pdate(nr)
    lq = S.pdate(rec.get("latestQ"))
    if (rec.get("v") or 0) < S.SCHEMA and age >= 1:       # saved before new fields were added: refresh gradually, oldest first
        return 2
    if nrd and nrd + timedelta(days=1) <= today <= nrd + timedelta(days=12):
        if fetched < nrd + timedelta(days=1):
            return 1
        if age >= 1 and (lq is None or lq < nrd - timedelta(days=30)):
            return 1
    expected = quarter_end_on_or_before(today - timedelta(days=60))
    if lq is not None and lq < expected and age >= 7:
        return 2
    if lq is None and age >= 30:
        return 2
    if age >= 100:
        return 2
    return None


def build_queue(syms, today, force=None, everything=False):
    prev = S.load_daily()
    cal = S.results_dates()
    boost = S.boosted()
    queue = []
    for sym in syms:
        rec = S.load_static(sym)
        nr = cal.get(sym) or S.daily_row(prev, sym).get("nr")
        p = 0 if (everything or (force and sym in force)) else priority(rec, nr, today)
        if p is None:
            continue
        fetched = (rec or {}).get("fetched") or ""
        queue.append((p, 0 if sym in boost else 1, fetched, sym, rec))
    queue.sort(key=lambda x: x[:4])
    return queue


def run(queue, budget_s, workers, limit=None):
    start = time.time()
    lock = threading.Lock()
    state = {"done": 0, "ok": 0, "nodata": 0, "err": 0, "rl": 0, "abort": False, "bytes": 0, "raw": 0, "pause_until": 0.0}
    PAUSE_S = float(os.environ.get("DETAIL_PAUSE_S", "60"))      # cooldown after a rate limit
    PAUSE_LONG_S = float(os.environ.get("DETAIL_PAUSE_LONG_S", "180"))  # cooldown after repeated limits
    items = queue[:limit] if limit else queue
    it = iter(items)

    def take():
        with lock:
            if state["abort"] or time.time() - start > budget_s:
                return None
            return next(it, None)

    def worker():
        while True:
            job = take()
            if job is None:
                return
            _, _, _, sym, prev = job
            # Respect a cooldown from an earlier rate limit. The run keeps going; it only ends at its time budget.
            while True:
                with lock:
                    wait = state["pause_until"] - time.time()
                if wait <= 0 or time.time() - start > budget_s:
                    break
                time.sleep(min(wait, 30))
            try:
                rec = None
                for attempt in range(3):
                    try:
                        rec = fetch_one(sym)
                        break
                    except RateLimited:
                        with lock:
                            state["rl"] += 1
                        time.sleep(1.5 + random.random() * 1.5)   # short retry; the shared pause below does the real waiting
                else:
                    # Not a failure: the stock stays queued for the next run. Pause everyone and carry on.
                    with lock:
                        cool = PAUSE_LONG_S if state["rl"] >= 12 else PAUSE_S
                        state["pause_until"] = max(state["pause_until"], time.time() + cool)
                        if state["rl"] == 12:
                            print("Yahoo is rate-limiting; pausing for a while between requests. Stocks not reached stay queued.", flush=True)
                    continue
                if rec["coverage"]["found"] < 5 and not rec["quarterly"]:
                    rec = stub(sym, prev)
                    with lock:
                        state["nodata"] += 1
                else:
                    with lock:
                        state["ok"] += 1
                        state["rl"] = max(0, state["rl"] - 1)
                keep_history(rec, S.load_static(sym))
                b, r = S.dump_gz(rec, S.qpath(sym))
                with lock:
                    state["bytes"] += b
                    state["raw"] += r
            except Exception as e:
                with lock:
                    state["err"] += 1
                print(sym, "failed:", str(e)[:120])
            finally:
                with lock:
                    state["done"] += 1
                    if state["done"] % 50 == 0:
                        print(f"  {state['done']}/{len(items)} done, {int(time.time() - start)}s", flush=True)
            time.sleep(0.25 + random.random() * 0.25)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for _ in range(workers):
            ex.submit(worker)
    return state, len(items)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("budget", nargs="?", type=float, default=30, help="minutes")
    ap.add_argument("--workers", type=int, default=int(os.environ.get("DL_WORKERS", 4)))
    ap.add_argument("--limit", type=int)
    ap.add_argument("--force", default="")
    ap.add_argument("--all", action="store_true", help="refetch every stock regardless of schedule")
    a = ap.parse_args(argv)
    today = S.today_ist()
    syms = S.symbols()
    force = {x.strip().upper() for x in a.force.split(",") if x.strip()}
    queue = build_queue(syms, today, force, a.all)
    by_p = {p: sum(1 for q in queue if q[0] == p) for p in range(4)}
    print(f"{len(syms)} stocks. Due: first load {by_p[0]}, results {by_p[1]}, safety net {by_p[2]}, retry {by_p[3]}.")
    if not queue:
        print("Nothing is due.")
        return 0
    st, n = run(queue, a.budget * 60, max(1, a.workers), a.limit)
    mb = lambda x: f"{x / 1e6:.2f} MB"
    print(f"Fetched {st['ok']} with data, {st['nodata']} without data, {st['err']} errors; {n - st['done']} left for the next run. "
          f"Written {mb(st['bytes'])} compressed ({mb(st['raw'])} raw).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
