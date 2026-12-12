"""Research table for EVERY stock -> public/fs.bin (gzip JSON). No network: it only reads what the fetchers saved.

Inputs   public/dq/SYMBOL.bin (quarterly tier: statements, ratios, dividends, holders)
         public/dd.bin        (daily tier: price, returns, RSI, PE, PB, market cap, yield, analyst targets)
Output   one row per stock: a 0-100 score, five sub-scores, a verdict, three horizon scores, the metrics behind them,
         and plain-English reasons (strengths and concerns).

Sub-scores (each 0-100, built only from numbers that exist; missing numbers are skipped and the rest re-weighted):
  Quality    return on equity, return on assets, margins, cash conversion, free cash flow record
  Growth     revenue and profit growth over the saved years, latest quarter vs the same quarter last year
  Safety     debt to equity, interest cover, current ratio, insider holding, Yahoo governance risk
             (banks and finance companies are not judged on debt to equity or operating margin)
  Value      PE against the sector median and against a fixed scale, PB, PEG, dividend yield, analyst upside
  Momentum   6 and 12 month return, 50 and 200 day averages, RSI, distance from the 52-week high

Total = Quality 25%, Growth 25%, Safety 15%, Value 20%, Momentum 15%. "Business score" (fq) leaves Momentum out.
Hard flags cap or reduce the score (losses, negative equity, thin trading, very small company).
These are fixed rules for surfacing candidates. They are NOT back-tested and are not investment advice.

Usage: python scripts/build_scores.py
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone

import dlstore as S

OUT = S.PUB / "fs.bin"
VERSION = 1
W = {"q": 0.25, "g": 0.25, "s": 0.15, "v": 0.20, "m": 0.15}
COLS = ["nm", "sec", "sc", "fq", "q", "g", "s", "v", "m", "ver", "hs", "hm", "hl", "pr", "sr", "cov",
        "roe", "rg", "pg", "de", "pe", "spe", "pb", "dy", "mc", "r6m", "tov", "fl", "pos", "neg"]


def num(x, d=2):
    try:
        x = float(x)
        return None if math.isnan(x) or math.isinf(x) else round(x, d)
    except (TypeError, ValueError):
        return None


def lin(x, bad, good):
    """0 at `bad`, 100 at `good`, straight line between, clamped. Works in either direction."""
    if x is None:
        return None
    if bad == good:
        return 50.0
    t = (x - bad) / (good - bad)
    return max(0.0, min(1.0, t)) * 100


def avg(parts, need=2):
    """Weighted mean of (score, weight) pairs, skipping missing scores. None when fewer than `need` inputs exist,
    because a score built from one number is not reliable."""
    p = [(s, w) for s, w in parts if s is not None]
    if len(p) < need:
        return None
    return sum(s * w for s, w in p) / sum(w for _, w in p)


def median(v):
    v = sorted(v)
    if not v:
        return None
    m = len(v) >> 1
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2


def ttm(rec, key):
    """Sum of the last four quarters when they are four consecutive quarters, else None."""
    q = rec.get("quarterly") or []
    if len(q) < 4 or any(r.get(key) is None for r in q[:4]):
        return None
    ds = [S.pdate(r.get("quarterEnd")) for r in q[:4]]
    if not all(ds) or not all(55 <= (ds[i] - ds[i + 1]).days <= 125 for i in range(3)) or (ds[0] - ds[3]).days > 300:
        return None
    return sum(r[key] for r in q[:4])


def years(rec, stmt, key):
    """Annual series for one line, newest first: [(year_end, value)]."""
    m = ((rec.get("annual") or {}).get(stmt) or {}).get(key) or {}
    return sorted(((k, v) for k, v in m.items() if isinstance(v, (int, float))), reverse=True)


def cagr(series):
    """Compound yearly growth across the saved years. Needs positive ends; otherwise None."""
    if len(series) < 2:
        return None
    (d1, new), (d0, old) = series[0], series[-1]
    a, b = S.pdate(d1), S.pdate(d0)
    if not a or not b or old <= 0 or new <= 0:
        return None
    yrs = (a - b).days / 365.25
    return ((new / old) ** (1 / yrs) - 1) * 100 if yrs >= 1.5 else None


def metrics(rec, d, today):
    """Every number the scores use, as a flat dict. Missing is None."""
    i = rec.get("info") or {}
    sector = i.get("sector") or ""
    fin = "financ" in sector.lower()
    m = {"sec": sector or "Unknown", "ind": i.get("industry"), "fin": fin}
    for k in ("px", "mc", "tov", "pe", "pb", "dy", "up", "na", "r1m", "r6m", "r1y", "a50", "a200", "rsi", "vsr", "hi52", "nr", "pd"):
        m[k] = d.get(k)
    px, hi = m["px"], m["hi52"]
    m["fh"] = num((px / hi - 1) * 100, 1) if px and hi else None

    ni_y, eq_y = years(rec, "income", "netIncome"), years(rec, "balance", "equity")
    roe = i.get("returnOnEquity")
    roe = roe * 100 if isinstance(roe, (int, float)) else None
    if roe is None and ni_y and eq_y and eq_y[0][1] > 0:
        roe = ni_y[0][1] / eq_y[0][1] * 100
    m["roe"] = num(max(-100, min(200, roe)), 1) if roe is not None else None
    r3 = []
    for (yd, n) in ni_y[:3]:
        e = dict(eq_y).get(yd)
        if e and e > 0:
            r3.append(n / e * 100)
    m["roe3"] = num(sum(r3) / len(r3), 1) if len(r3) >= 2 else None
    roa = i.get("returnOnAssets")
    m["roa"] = num(roa * 100, 2) if isinstance(roa, (int, float)) else None

    rev_t, ni_t = ttm(rec, "revenue"), ttm(rec, "netIncome")
    rev_y = years(rec, "income", "revenue")
    if rev_t and ni_t is not None:
        m["nm"] = num(ni_t / rev_t * 100, 1)
    elif rev_y and ni_y and rev_y[0][1]:
        m["nm"] = num(ni_y[0][1] / rev_y[0][1] * 100, 1)
    else:
        pm = i.get("profitMargins")
        m["nm"] = num(pm * 100, 1) if isinstance(pm, (int, float)) else None
    m["ni_ttm"] = ni_t if ni_t is not None else (ni_y[0][1] if ni_y else None)
    op_t = ttm(rec, "operatingIncome")
    if not fin:
        if op_t is not None and rev_t:
            m["opm"] = num(op_t / rev_t * 100, 1)
        else:
            om = i.get("operatingMargins")
            m["opm"] = num(om * 100, 1) if isinstance(om, (int, float)) else None
    else:
        m["opm"] = None

    m["rg"] = num(cagr(rev_y), 1)
    m["pg"] = num(cagr(ni_y), 1)
    q = rec.get("quarterly") or []
    m["rq"] = q[0].get("revYoY") if q else None
    m["pq"] = q[0].get("profitYoY") if q else None
    m["pqq"] = q[0].get("profitQoQ") if q else None
    m["lq"] = rec.get("latestQ")

    debt, eq = years(rec, "balance", "totalDebt"), years(rec, "balance", "equity")
    m["de"] = num(debt[0][1] / eq[0][1], 2) if (not fin) and debt and eq and eq[0][1] > 0 else None
    m["negeq"] = bool(eq and eq[0][1] <= 0)
    inte = dict(years(rec, "income", "interestExpense"))
    opi = dict(years(rec, "income", "operatingIncome"))
    pbt = dict(years(rec, "income", "pretaxIncome"))
    icr = None
    if not fin and inte:
        yd = max(inte)
        e = opi.get(yd)
        if e is None and yd in pbt:
            e = pbt[yd] + inte[yd]
        if e is not None and inte[yd] > 0:
            icr = e / inte[yd]
        elif e is not None and inte[yd] <= 0:
            icr = 50.0                                     # no interest to pay
    m["icr"] = num(icr, 1)
    cr = i.get("currentRatio")
    m["cr"] = num(cr, 2) if (not fin) and isinstance(cr, (int, float)) else None
    ocf, ni_ys = dict(years(rec, "cashflow", "operatingCashFlow")), dict(years(rec, "income", "netIncome"))
    conv = None
    if not fin and ocf and ni_ys:
        yd = max(ocf)
        if ni_ys.get(yd, 0) > 0:
            conv = ocf[yd] / ni_ys[yd]
    m["conv"] = num(conv, 2)
    fcf = years(rec, "cashflow", "freeCashFlow")[:4]
    m["fcfpos"] = (sum(1 for _, v in fcf if v > 0), len(fcf)) if (not fin) and len(fcf) >= 3 else None
    ins = i.get("heldPercentInsiders")
    m["prom"] = num(ins * 100, 1) if isinstance(ins, (int, float)) else None
    rk = i.get("overallRisk")
    m["risk"] = rk if isinstance(rk, (int, float)) else None
    by = (rec.get("corporate") or {}).get("dividendsByYear") or {}
    recent = [str(today.year - k) for k in range(0, 5)]
    m["divy"] = sum(1 for y in recent if by.get(y)) if by else 0
    m["peg"] = num(m["pe"] / m["pg"], 2) if m["pe"] and m["pe"] > 0 and m["pg"] and m["pg"] > 0 else None
    return m


def sub_scores(m, sec_med):
    """Five 0-100 scores from the metrics. Missing inputs are skipped, never guessed."""
    fin = m["fin"]
    q = avg([
        (lin(m["roe"], 5, 22), 3), (lin(m["roe3"], 6, 22), 1.5),
        (lin(m["roa"], 0.4, 2.2) if fin else lin(m["roa"], 2, 12), 1),
        (lin(m["nm"], 8, 30) if fin else lin(m["nm"], 0, 18), 1.5),
        (lin(m["opm"], 5, 25), 1.5),
        (lin(m["conv"], 0.3, 1.2), 1.5),
        (lin(m["fcfpos"][0] / m["fcfpos"][1], 0.25, 1.0) if m["fcfpos"] else None, 1),
    ])
    gq = lin(m["pq"], -15, 30)
    g = avg([
        (lin(m["rg"], 0, 20), 2), (lin(m["pg"], 0, 25), 2.5),
        (lin(m["rq"], 0, 25), 1.5), (gq, 2), (lin(m["pqq"], -15, 25), 0.7),
    ])
    s = avg([
        (lin(m["de"], 2.0, 0.3), 3), (lin(m["icr"], 1.5, 8), 2), (lin(m["cr"], 0.8, 2.0), 1),
        (lin(m["prom"], 15, 55), 1.2), (lin(m["risk"], 9, 2), 1),
    ])
    v = None
    pe, spe = m["pe"], sec_med.get("pe")
    comps = []
    if pe and pe > 0:
        comps += [(lin(pe, 50, 12), 2)]
        if spe:
            comps += [(lin(pe / spe, 1.6, 0.6), 2)]
        comps += [(lin(m["peg"], 2.5, 0.7), 1.5)] if m["peg"] else []
    elif m["ni_ttm"] is not None and m["ni_ttm"] < 0:
        comps += [(5, 3)]                                   # loss-making: nothing to value on earnings
    comps += [(lin(m["pb"], 4 if fin else 8, 1), 1.2)] if m["pb"] and m["pb"] > 0 else []
    comps += [(lin(m["dy"], 0, 4), 0.8)] if m["dy"] is not None else []
    comps += [(lin(m["up"], -10, 30), 1.0)] if m["up"] is not None and (m["na"] or 0) >= 3 else []
    v = avg(comps)
    rs = m["rsi"]
    rsi_s = None if rs is None else (lin(rs, 25, 45) if rs < 45 else 100 if rs <= 65 else lin(rs, 85, 65))
    mo = avg([
        (lin(m["r6m"], -20, 40), 2), (lin(m["r1y"], -20, 60), 1.5),
        (None if m["a200"] is None else 100.0 * m["a200"], 1.5), (None if m["a50"] is None else 100.0 * m["a50"], 1),
        (rsi_s, 1), (lin(m["fh"], -35, 0), 1),
    ])
    return {"q": q, "g": g, "s": s, "v": v, "m": mo}


def flags(m, subs):
    """(hard, notes): hard flags change the score; notes are only shown."""
    hard, notes = [], []
    if m["ni_ttm"] is not None and m["ni_ttm"] < 0:
        hard.append("Loss-making over the last year")
    if m["negeq"]:
        hard.append("Negative net worth (liabilities exceed assets)")
    if m["tov"] is not None and m["tov"] < 0.5:
        hard.append("Thinly traded (under ₹0.5 crore a day), hard to exit")
    if m["mc"] is not None and m["mc"] < 300:
        notes.append("Very small company (market cap under ₹300 crore)")
    if m["pe"] and m["pe"] > 80:
        notes.append("Very high P/E (over 80): the price assumes strong growth")
    if m["r1y"] is not None and m["r1y"] > 250:
        notes.append("Price has more than tripled in a year: rallies this sharp often reverse")
    if m["pq"] is not None and m["pqq"] is not None and m["pq"] < -20 and m["pqq"] < -10:
        notes.append("Profit is falling both against last year and last quarter")
    lq = S.pdate(m.get("lq"))
    if lq and (S.today_ist() - lq).days > 200:
        notes.append("Latest results held are over 200 days old")
    if m["prom"] is not None and m["prom"] < 10 and (m["mc"] or 0) < 5000:
        notes.append("Very low insider holding")
    return hard, notes


def reasons(m, subs, sec_med, sec_name):
    """Plain-English strengths and concerns, most important first."""
    pos, neg = [], []

    def P(w, t):
        pos.append((w, t))

    def N(w, t):
        neg.append((w, t))
    f1 = lambda x: ("0" if abs(x) < 0.05 else f"{x:.1f}".rstrip("0").rstrip("."))
    if m["roe"] is not None:
        (P(9, f"Return on equity {f1(m['roe'])}% (strong)") if m["roe"] >= 18 else
         N(8, f"Return on equity only {f1(m['roe'])}%") if m["roe"] < 10 else None)
    if m["roe3"] is not None and m["roe3"] >= 16 and (m["roe"] or 0) < 16:
        P(4, f"Average ROE over the saved years {f1(m['roe3'])}%")
    if m["rg"] is not None:
        (P(8, f"Revenue grew {f1(m['rg'])}% a year over the saved years") if m["rg"] >= 15 else
         N(6, f"Revenue growth slow ({f1(m['rg'])}% a year)") if m["rg"] < 5 else None)
    if m["pg"] is not None:
        (P(9, f"Profit grew {f1(m['pg'])}% a year over the saved years") if m["pg"] >= 18 else
         N(8, f"Profit growth weak ({f1(m['pg'])}% a year)") if m["pg"] < 5 else None)
    if m["pq"] is not None:
        (P(6, f"Latest quarter profit {f1(m['pq'])}% above a year ago") if m["pq"] >= 20 else
         N(8, f"Latest quarter profit {f1(abs(m['pq']))}% below a year ago") if m["pq"] <= -10 else None)
    if m["opm"] is not None and m["opm"] >= 20:
        P(5, f"Operating margin {f1(m['opm'])}%")
    if m["opm"] is not None and 0 <= m["opm"] < 7:
        N(4, f"Thin operating margin ({f1(m['opm'])}%)")
    if m["de"] is not None:
        (P(7, f"Low debt (debt to equity {m['de']:.2f})") if m["de"] <= 0.4 else
         N(9, f"High debt (debt to equity {m['de']:.2f})") if m["de"] >= 1.5 else None)
    if m["icr"] is not None and m["icr"] < 2.5:
        N(8, f"Interest cover only {f1(m['icr'])}x: profit barely covers interest")
    if m["conv"] is not None:
        (P(5, f"Cash flow backs the profit ({m['conv']:.1f}x of net profit)") if m["conv"] >= 1 else
         N(7, "Operating cash flow is well below reported profit") if m["conv"] < 0.5 else None)
    if m["fcfpos"] and m["fcfpos"][0] == m["fcfpos"][1] and m["fcfpos"][1] >= 3:
        P(4, f"Free cash flow positive in each of the last {m['fcfpos'][1]} years")
    if m["fcfpos"] and m["fcfpos"][0] <= m["fcfpos"][1] // 2:
        N(5, "Free cash flow is negative in most saved years")
    spe = sec_med.get("pe")
    if m["pe"] and m["pe"] > 0 and spe:
        r = m["pe"] / spe
        (P(7, f"P/E {f1(m['pe'])} is below the {sec_name} median ({f1(spe)})") if r <= 0.8 else
         N(7, f"P/E {f1(m['pe'])} is above the {sec_name} median ({f1(spe)})") if r >= 1.4 else None)
    if m["peg"] is not None:
        (P(5, f"PEG {m['peg']:.2f}: growth is cheap for the price") if m["peg"] <= 1 else
         N(4, f"PEG {m['peg']:.2f}: growth is expensive for the price") if m["peg"] >= 2.5 else None)
    if m["dy"] and m["dy"] >= 2:
        P(3, f"Dividend yield {f1(m['dy'])}%")
    if m["divy"] >= 5 and (m["dy"] or 0) > 0:
        P(2, "Paid a dividend in each of the last five years")
    if m["up"] is not None and (m["na"] or 0) >= 5:
        (P(4, f"Analysts' average target is {f1(m['up'])}% above the price ({m['na']} analysts)") if m["up"] >= 15 else
         N(3, f"Price is {f1(abs(m['up']))}% above analysts' average target") if m["up"] <= -5 else None)
    if m["a200"] == 1 and m["a50"] == 1:
        P(5, "Price is above its 50-day and 200-day averages (uptrend)")
    if m["a200"] == 0:
        N(6, "Price is below its 200-day average (downtrend)")
    if m["r6m"] is not None:
        (P(4, f"{f1(m['r6m'])}% gain in six months") if m["r6m"] >= 25 else
         N(4, f"{f1(abs(m['r6m']))}% fall in six months") if m["r6m"] <= -15 else None)
    if m["rsi"] is not None and m["rsi"] >= 75:
        N(4, f"RSI {m['rsi']:.0f}: short-term overbought")
    if m["rsi"] is not None and m["rsi"] <= 30:
        P(2, f"RSI {m['rsi']:.0f}: oversold, a bounce is possible") if (subs["q"] or 0) >= 60 else N(2, f"RSI {m['rsi']:.0f}: heavy selling")
    if m["fh"] is not None and m["fh"] <= -40:
        N(3, f"{abs(m['fh']):.0f}% below its 52-week high")
    if m["prom"] is not None and m["prom"] >= 50:
        P(2, f"Insiders hold {f1(m['prom'])}%")
    if m["risk"] is not None and m["risk"] >= 8:
        N(4, f"Yahoo's governance risk score is high ({int(m['risk'])} of 10)")
    top = lambda L, n: [t for _, t in sorted(L, key=lambda x: -x[0])[:n]]
    return top(pos, 5), top(neg, 5)


def verdict(total, subs, m, hard, cov):
    """Code: BUY, ACC (accumulate), WATCH, HOLD, WEAK, AVOID, NA."""
    if cov < 3:
        return "NA"
    up = m["a200"] != 0                                      # trend not broken (unknown counts as not broken)
    cheap_enough = subs["v"] is None or subs["v"] >= 25
    if total < 35 or ("Negative net worth" in " ".join(hard) and total < 50):
        return "AVOID"
    if total < 45:
        return "WEAK"
    if total < 58:
        return "HOLD"
    if total < 70:
        return "ACC" if up else "WATCH"
    return "BUY" if up and cheap_enough and not hard else ("ACC" if up and not hard else "WATCH")


def build(today=None):
    today = today or S.today_ist()
    prev = S.load_daily()
    syms = S.symbols()
    names = S.names()
    recs = {}
    for s in syms:
        rec, d = S.load_static(s), S.daily_row(prev, s)
        if d and d.get("px"):
            recs[s] = (rec if rec and rec.get("status") == "ok" else None, d)
    # pass 1: metrics, and sector medians over stocks that have real figures
    met = {}
    for s, (rec, d) in recs.items():
        if rec:
            met[s] = metrics(rec, d, today)
    by_sec = {}
    for s, m in met.items():
        by_sec.setdefault(m["sec"], []).append(m)
    allpe = [m["pe"] for m in met.values() if m["pe"] and 0 < m["pe"] < 200]
    mk = {"pe": median(allpe), "roe": median([m["roe"] for m in met.values() if m["roe"] is not None]),
          "pb": median([m["pb"] for m in met.values() if m["pb"] and m["pb"] > 0])}
    secmed = {}
    for sec, L in by_sec.items():
        pes = [x["pe"] for x in L if x["pe"] and 0 < x["pe"] < 200]
        roes = [x["roe"] for x in L if x["roe"] is not None]
        pbs = [x["pb"] for x in L if x["pb"] and x["pb"] > 0]
        secmed[sec] = {"n": len(L), "pe": median(pes) if len(pes) >= 5 else mk["pe"],
                       "roe": median(roes) if len(roes) >= 5 else mk["roe"], "pb": median(pbs) if len(pbs) >= 5 else mk["pb"]}
    # pass 2: scores
    out = {}
    for s, (rec, d) in recs.items():
        m = met.get(s)
        if not m:                                            # price only: technical view, no company figures
            sub = {"q": None, "g": None, "s": None, "v": None, "m": None}
            mm = {"px": d.get("px"), "r6m": d.get("r6m"), "r1y": d.get("r1y"), "a50": d.get("a50"), "a200": d.get("a200"),
                  "rsi": d.get("rsi"), "hi52": d.get("hi52")}
            px, hi = mm["px"], mm["hi52"]
            mm["fh"] = (px / hi - 1) * 100 if px and hi else None
            sub["m"] = avg([(lin(mm["r6m"], -20, 40), 2), (lin(mm["r1y"], -20, 60), 1.5),
                            (None if mm["a200"] is None else 100.0 * mm["a200"], 1.5), (None if mm["a50"] is None else 100.0 * mm["a50"], 1),
                            (lin(mm["fh"], -35, 0), 1)])
            out[s] = {"nm": names.get(s), "sec": "Unknown", "sc": None, "fq": None, **{k: num(v, 0) for k, v in sub.items()},
                      "ver": "NA", "hs": num(sub["m"], 0), "hm": None, "hl": None, "cov": 0, "mc": d.get("mc"), "tov": d.get("tov"),
                      "r6m": d.get("r6m"), "pe": None, "pb": None, "dy": None, "fl": ["No company statements saved yet for this stock"],
                      "pos": [], "neg": []}
            continue
        sm = secmed.get(m["sec"], mk)
        sub = sub_scores(m, sm)
        cov = sum(1 for k in ("q", "g", "s", "v") if sub[k] is not None)
        fq = avg([(sub[k], W[k]) for k in ("q", "g", "s", "v")], need=1)
        total = avg([(sub[k], W[k]) for k in W], need=1)
        hard, notes = flags(m, sub)
        if total is not None:
            if any(h.startswith("Loss") for h in hard):
                total -= 15
            if m["negeq"]:
                total -= 15
            if any(h.startswith("Thinly") for h in hard):
                total = min(total, 55)
            if m["mc"] is not None and m["mc"] < 300:
                total = min(total, 70)
            total = max(0.0, total)
        pos, neg = reasons(m, sub, sm, m["sec"])
        ver = verdict(total, sub, m, hard, cov) if total is not None else "NA"
        hl = fq
        hm = avg([(fq, 0.6), (sub["m"], 0.4)], need=1)
        out[s] = {
            "nm": names.get(s) or (rec.get("info") or {}).get("shortName"), "sec": m["sec"],
            "sc": num(total, 0), "fq": num(fq, 0), **{k: num(sub[k], 0) for k in ("q", "g", "s", "v", "m")},
            "ver": ver, "hs": num(sub["m"], 0), "hm": num(hm, 0), "hl": num(hl, 0), "cov": cov,
            "roe": m["roe"], "rg": m["rg"], "pg": m["pg"], "de": m["de"], "pe": m["pe"], "spe": num(sm.get("pe"), 1),
            "pb": m["pb"], "dy": m["dy"], "mc": m["mc"], "r6m": m["r6m"], "tov": m["tov"],
            "fl": hard + notes, "pos": pos, "neg": neg,
        }
    # ranks: market percentile and rank inside the sector, among stocks that could be scored
    sc = sorted((r["sc"], s) for s, r in out.items() if r["sc"] is not None and r["ver"] != "NA")
    n = len(sc)
    for k, (_, s) in enumerate(sc):
        out[s]["pr"] = round((k + 1) / n * 100) if n else None
    bys = {}
    for _, s in sc:
        bys.setdefault(out[s]["sec"], []).append(s)
    for sec, L in bys.items():
        L.sort(key=lambda s: -out[s]["sc"])
        for k, s in enumerate(L):
            out[s]["sr"] = k + 1
        secmed.setdefault(sec, {})["scored"] = len(L)
        secmed[sec]["sc"] = median([out[s]["sc"] for s in L])
    secs = sorted(secmed)
    sidx = {s: i for i, s in enumerate(secs)}
    for r in out.values():
        r["sec"] = sidx.get(r["sec"], -1) if r["sec"] in sidx else -1
    rows = {s: [r.get(c) for c in COLS] for s, r in out.items()}
    counts = {}
    for r in out.values():
        counts[r["ver"]] = counts.get(r["ver"], 0) + 1
    asof = max((d.get("pd") for _, d in recs.values() if d.get("pd")), default=today.isoformat())
    return {"v": VERSION, "asOf": asof, "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "cols": COLS, "secs": secs,
            "sectors": {sidx[k]: {"n": v.get("n"), "pe": num(v.get("pe"), 1), "roe": num(v.get("roe"), 1), "pb": num(v.get("pb"), 2),
                                  "scored": v.get("scored"), "sc": num(v.get("sc"), 0)} for k, v in secmed.items() if k in sidx},
            "market": {"pe": num(mk["pe"], 1), "roe": num(mk["roe"], 1), "pb": num(mk["pb"], 2)},
            "meta": {"stocks": len(out), "scored": n, "verdicts": counts}, "rows": rows}


def main():
    payload = build()
    if not payload["rows"]:
        sys.exit("No stocks to score (dd.bin missing).")
    b, raw = S.dump_gz(payload, OUT)
    print(f"Research table: {payload['meta']['stocks']} stocks ({payload['meta']['scored']} scored), "
          f"{b / 1e3:.0f} KB compressed ({raw / 1e3:.0f} KB raw). Verdicts: {payload['meta']['verdicts']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
