"""Nightly full-detail importer.

Writes one JSON file per stock to public/details/SYMBOL.json, plus public/details/index.json with
the time of each refresh and how many fields were found for each stock. The portal reads these
static files directly, so a stock page never waits on Yahoo.

Data source: Yahoo Finance through yfinance (the same source the NSE/BSE MCP server uses).
Every value is either a number, text, a list, or null. null means Yahoo did not supply it.
Nothing is estimated here.

Usage: python scripts/fetch_details.py [budget_minutes]
"""
import csv
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "details"
BUDGET = float(sys.argv[1]) * 60 if len(sys.argv) > 1 else 25 * 60

# Ratios and per-share values from yfinance's info dictionary, stored as returned
INFO_FIELDS = [
    "shortName", "sector", "industry", "exchange", "currency",
    "marketCap", "enterpriseValue", "sharesOutstanding", "floatShares",
    "trailingPE", "forwardPE", "priceToBook", "trailingEps", "forwardEps", "bookValue",
    "dividendYield", "payoutRatio", "lastDividendValue", "lastDividendDate", "exDividendDate",
    "beta", "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "averageVolume10days",
    "profitMargins", "operatingMargins", "grossMargins", "returnOnEquity", "returnOnAssets",
    "debtToEquity", "currentRatio", "quickRatio", "freeCashflow", "operatingCashflow",
    "totalRevenue", "revenueGrowth", "earningsGrowth", "earningsQuarterlyGrowth",
    "heldPercentInsiders", "heldPercentInstitutions",
    "targetMeanPrice", "targetHighPrice", "targetLowPrice", "numberOfAnalystOpinions", "recommendationKey",
]

# Rows from the annual statements, mapped to short keys. Monetary values are converted to crore.
ANNUAL_ROWS = {
    "income": {
        "revenue": ["Total Revenue", "Operating Revenue"],
        "grossProfit": ["Gross Profit"],
        "operatingIncome": ["Operating Income"],
        "ebitda": ["EBITDA", "Normalized EBITDA"],
        "netIncome": ["Net Income", "Net Income Common Stockholders"],
        "epsDiluted": ["Diluted EPS"],
        "epsBasic": ["Basic EPS"],
    },
    "balance": {
        "totalAssets": ["Total Assets"],
        "totalDebt": ["Total Debt"],
        "equity": ["Stockholders Equity", "Common Stock Equity"],
        "cash": ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"],
    },
    "cashflow": {
        "operatingCashFlow": ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"],
        "capex": ["Capital Expenditure"],
        "freeCashFlow": ["Free Cash Flow"],
    },
}
EPS_KEYS = {"epsDiluted", "epsBasic"}


def clean(x):
    """Turn numpy/pandas values into plain JSON values. NaN and inf become null."""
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


def statement(df, rows, scale_crore=True, periods=4):
    """Pick the named rows from a yfinance statement (labels as rows, dates as columns)."""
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
            v = clean(df.loc[label, col])
            if v is None:
                continue
            if key not in EPS_KEYS and scale_crore and isinstance(v, (int, float)):
                v = round(v / 1e7, 2)
            elif isinstance(v, float):
                v = round(v, 2)
            series[str(col)[:10]] = v
        if series:
            out[key] = series
    return out


def dividends(t):
    try:
        s = t.dividends
    except Exception:
        return None
    if s is None or len(s) == 0:
        return {"count": 0, "last10": [], "total5y": 0}
    now = datetime.now(timezone.utc)
    recent = [(d.strftime("%Y-%m-%d"), round(float(a), 2)) for d, a in s.items()]
    total5 = 0.0
    for d, a in s.items():
        try:
            if (now - d.to_pydatetime().replace(tzinfo=timezone.utc)).days <= 5 * 365:
                total5 += float(a)
        except Exception:
            pass
    return {"count": len(recent), "last10": recent[-10:], "total5y": round(total5, 2)}


def holders(t):
    out = {"major": None, "institutional": None}
    try:
        mh = t.major_holders
        if mh is not None and not mh.empty:
            # yfinance returns two columns: value and description (newer versions) or index/label (older)
            rows = []
            for i in range(len(mh)):
                vals = [clean(x) for x in mh.iloc[i].tolist()]
                rows.append([str(v) for v in vals])
            out["major"] = rows
    except Exception:
        pass
    try:
        ih = t.institutional_holders
        if ih is not None and not ih.empty:
            top = []
            for _, r in ih.head(10).iterrows():
                top.append({
                    "holder": str(r.get("Holder", "")),
                    "shares": int(r.get("Shares", 0) or 0),
                    "pctOut": round(float(r.get("% Out", 0) or 0) * 100, 2),
                    "reported": str(r.get("Date Reported", ""))[:10],
                    "valueCr": round(float(r.get("Value", 0) or 0) / 1e7, 2),
                })
            out["institutional"] = top
    except Exception:
        pass
    return out



QUARTER_ROWS = {
    "income": {
        "revenue": ["Total Revenue", "Operating Revenue"],
        "operatingIncome": ["Operating Income"],
        "netIncome": ["Net Income", "Net Income Common Stockholders"],
        "epsDiluted": ["Diluted EPS"],
        "epsBasic": ["Basic EPS"],
    },
    "balance": {
        "totalDebt": ["Total Debt"],
        "equity": ["Stockholders Equity", "Common Stock Equity"],
    },
    "cashflow": {
        "operatingCashFlow": ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"],
        "freeCashFlow": ["Free Cash Flow"],
    },
}


def quarterly_block(t):
    """Up to 12 quarters, newest first. Each row carries its own year-on-year and quarter-on-quarter change where the earlier quarter exists."""
    parts = {}
    for stmt, attr in [("income", "quarterly_financials"), ("balance", "quarterly_balance_sheet"), ("cashflow", "quarterly_cashflow")]:
        parts[stmt] = statement(getattr(t, attr, None), QUARTER_ROWS[stmt], periods=12)
    dates = sorted({d for stmt in parts.values() for m in stmt.values() for d in m}, reverse=True)[:12]
    rows = []
    for d in dates:
        r = {"quarterEnd": d}
        for stmt in parts.values():
            for k, series in stmt.items():
                if d in series:
                    r[k] = series[d]
        rev, op = r.get("revenue"), r.get("operatingIncome")
        r["opm"] = round(op / rev * 100, 1) if rev and op is not None else None
        rows.append(r)
    # growth against the same quarter one year earlier, and against the previous quarter
    from datetime import date as _d
    def parse(x):
        try:
            return _d.fromisoformat(x)
        except Exception:
            return None
    for r in rows:
        me = parse(r["quarterEnd"])
        r["revYoY"] = r["profitYoY"] = None
        if not me:
            continue
        for o in rows:
            od = parse(o["quarterEnd"])
            if od and 335 <= (me - od).days <= 395:
                if r.get("revenue") and o.get("revenue"):
                    r["revYoY"] = round((r["revenue"] / o["revenue"] - 1) * 100, 1)
                if r.get("netIncome") is not None and o.get("netIncome"):
                    r["profitYoY"] = round((r["netIncome"] / o["netIncome"] - 1) * 100, 1)
    for i, r in enumerate(rows[:-1]):
        nxt = rows[i + 1]
        r["profitQoQ"] = round((r["netIncome"] / nxt["netIncome"] - 1) * 100, 1) if r.get("netIncome") is not None and nxt.get("netIncome") else None
    if rows:
        rows[-1]["profitQoQ"] = None
    return rows


def corporate_actions(t):
    """Dividends and splits or bonus issues for the full history, plus the listing date when Yahoo has it."""
    out = {"dividends": [], "dividendsByYear": {}, "splits": [], "listed": None}
    try:
        s = t.dividends
        if s is not None and len(s):
            by = {}
            for d, a in s.items():
                day = d.strftime("%Y-%m-%d")
                out["dividends"].append({"date": day, "amount": round(float(a), 2)})
                by[d.year] = by.get(d.year, 0.0) + float(a)
            out["dividends"] = out["dividends"][-300:]
            out["dividendsByYear"] = {str(y): round(v, 2) for y, v in sorted(by.items())}
    except Exception:
        pass
    try:
        sp = t.splits
        if sp is not None and len(sp):
            for d, r in sp.items():
                ratio = float(r)
                out["splits"].append({"date": d.strftime("%Y-%m-%d"), "ratio": round(ratio, 4)})
    except Exception:
        pass
    try:
        h = t.history(period="max", interval="1mo", auto_adjust=False)
        if h is not None and len(h):
            out["listed"] = h.index[0].strftime("%Y-%m-%d")
    except Exception:
        pass
    return out


def fetch_one(sym):
    t = yf.Ticker(sym + ".NS")
    try:
        info = t.info or {}
    except Exception:
        info = {}
    rec = {
        "symbol": sym,
        "exchange": "NSE",
        "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "info": info_block(info),
        "annual": {
            "income": statement(getattr(t, "financials", None), ANNUAL_ROWS["income"]),
            "balance": statement(getattr(t, "balance_sheet", None), ANNUAL_ROWS["balance"]),
            "cashflow": statement(getattr(t, "cashflow", None), ANNUAL_ROWS["cashflow"]),
        },
        "dividends": dividends(t),
        "quarterly": quarterly_block(t),
        "corporate": corporate_actions(t),
        "holders": holders(t),
        "longBusinessSummary": (info.get("longBusinessSummary") or "")[:600] or None,
    }
    # Count how many fields have a value, so the portal can say what is missing
    flat = {}
    flat.update({f"info.{k}": v for k, v in rec["info"].items()})
    for stmt, rows in rec["annual"].items():
        for k, series in rows.items():
            flat[f"annual.{stmt}.{k}"] = series
    flat["quarterly"] = rec["quarterly"] or None
    flat["splits"] = rec["corporate"]["splits"] or None
    rec["coverage"] = {"found": sum(1 for v in flat.values() if v), "of": len(INFO_FIELDS) + sum(len(v) for v in ANNUAL_ROWS.values()) + 2}
    return rec


def universe():
    with open(ROOT / "universe.csv", newline="") as f:
        return [r["symbol"].strip() for r in csv.DictReader(f) if r.get("symbol")]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    syms = universe()
    start = time.time()
    index, failed = {}, []
    for i, sym in enumerate(syms):
        if time.time() - start > BUDGET:
            print(f"Time budget reached after {i} stocks; the rest keep their last saved file.")
            break
        try:
            rec = fetch_one(sym)
            if rec["coverage"]["found"] < 5:
                raise ValueError("too few fields returned")
            (OUT / f"{sym}.json").write_text(json.dumps(rec, separators=(",", ":"), default=str))
            index[sym] = {"fetched": rec["fetched"], "found": rec["coverage"]["found"], "of": rec["coverage"]["of"]}
        except Exception as e:
            failed.append(sym)
            print(sym, "failed:", str(e)[:120])
        time.sleep(0.4)  # be gentle with Yahoo
    # Keep saved files for stocks that were not refreshed this run
    for p in OUT.glob("*.json"):
        if p.name != "index.json" and p.stem not in index:
            try:
                prev = json.loads(p.read_text())
                index[p.stem] = {"fetched": prev.get("fetched"), "found": prev.get("coverage", {}).get("found"), "of": prev.get("coverage", {}).get("of"), "stale": True}
            except Exception:
                pass
    (OUT / "index.json").write_text(json.dumps({"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "count": len(index), "failed": failed, "stocks": index}, separators=(",", ":")))
    saved = sum(1 for v in index.values() if not v.get("stale"))
    print(f"Refreshed {saved} stocks; failed {len(failed)}; kept last saved copy for {len(index) - saved}.")


if __name__ == "__main__":
    main()
