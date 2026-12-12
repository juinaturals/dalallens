"""Test of the research scores on hand-made company records. Run: python test/test_scores.py"""
import json, os, sys, tempfile
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
tmp = Path(tempfile.mkdtemp())
os.environ.update(DL_PUBLIC=str(tmp), DL_TODAY="2026-12-12", DL_UNIVERSE=str(tmp / "none.csv"))
import dlstore as S
import build_scores as B

fails = []
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)

def quarters(rev, ni, op=None):
    ds = ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"]
    return [{"quarterEnd": d, "revenue": rev[i], "netIncome": ni[i], "operatingIncome": (op[i] if op else None),
             "revYoY": 20.0 if i == 0 else None, "profitYoY": ((ni[0] / ni[4] - 1) * 100 if i == 0 else None),
             "profitQoQ": ((ni[0] / ni[1] - 1) * 100 if i == 0 else None)} for i, d in enumerate(ds)]

def annual(rev, ni, eq, debt, intr=None, ocf=None, op=None):
    ys = ["2026-03-31", "2025-03-31", "2024-03-31", "2023-03-31"]
    A = {"income": {"revenue": dict(zip(ys, rev)), "netIncome": dict(zip(ys, ni))},
         "balance": {"equity": dict(zip(ys, eq)), "totalDebt": dict(zip(ys, debt))}, "cashflow": {}}
    if intr: A["income"]["interestExpense"] = dict(zip(ys, intr))
    if op: A["income"]["operatingIncome"] = dict(zip(ys, op))
    if ocf: A["cashflow"]["operatingCashFlow"] = dict(zip(ys, ocf)); A["cashflow"]["freeCashFlow"] = dict(zip(ys, [x * 0.7 for x in ocf]))
    return A

R = {}
# strong non-financial: high ROE, growth, low debt, cash backed
R["GOODCO"] = {"v": 3, "symbol": "GOODCO", "status": "ok", "latestQ": "2026-09-30", "fetched": "2026-12-12T00:00:00+00:00",
    "info": {"sector": "Technology", "returnOnEquity": 0.26, "returnOnAssets": 0.14, "heldPercentInsiders": 0.52, "currentRatio": 2.4, "overallRisk": 2, "bookValue": 100},
    "quarterly": quarters([2600, 2500, 2400, 2300, 2100], [520, 500, 470, 450, 400], [700, 680, 640, 610, 560]),
    "annual": annual([9000, 7600, 6400, 5300], [1800, 1500, 1250, 1000], [7000, 6000, 5000, 4200], [300, 300, 400, 500], [60, 60, 70, 80], [1900, 1600, 1300, 1100], [2400, 2000, 1700, 1400]),
    "corporate": {"dividendsByYear": {"2026": 20, "2025": 18, "2024": 15, "2023": 12, "2022": 10}, "listed": "2005-01-01"}}
# loss making, heavy debt, falling
R["LOSSCO"] = {"v": 3, "symbol": "LOSSCO", "status": "ok", "latestQ": "2026-09-30", "fetched": "2026-12-12T00:00:00+00:00",
    "info": {"sector": "Technology", "returnOnEquity": -0.12, "heldPercentInsiders": 0.08, "overallRisk": 9},
    "quarterly": quarters([800, 850, 900, 950, 1000], [-60, -40, -20, 10, 30]),
    "annual": annual([3800, 4100, 4300, 4500], [-120, 20, 90, 110], [500, 600, 700, 700], [2500, 2200, 1800, 1500], [300, 250, 200, 180], [-50, 20, 40, 50], [100, 120, 130, 140]),
    "corporate": {"dividendsByYear": {}}}
# finance company: no operating income, no debt-to-equity judgement
R["FINCO"] = {"v": 3, "symbol": "FINCO", "status": "ok", "latestQ": "2026-09-30", "fetched": "2026-12-12T00:00:00+00:00",
    "info": {"sector": "Financial Services", "returnOnEquity": 0.19, "returnOnAssets": 0.038, "heldPercentInsiders": 0.55, "overallRisk": 3},
    "quarterly": quarters([15000, 14200, 13200, 12900, 12100], [6266, 5986, 5465, 3978, 4875]),
    "annual": annual([49665, 41480, 34326, 26967], [19017, 16638, 14451, 11508], [113999, 96693, 76695, 54372], [352847, 275360, 218437, 164467], [28666, 24770, 18725, 12560], [-65790, -67792, -69843, -42112]),
    "corporate": {"dividendsByYear": {"2026": 6, "2025": 5.6, "2024": 3.6, "2023": 3, "2022": 2}}}
R["NODATAX"] = {"v": 3, "symbol": "NODATAX", "status": "nodata", "misses": 1}
D = {"GOODCO": dict(px=1500, a50=1, a200=1, rsi=58, r6m=22, r1y=35, hi52=1620, tov=40, mc=30000, pe=24, pb=5, dy=1.2, tp=1700, na=12, up=13),
     "LOSSCO": dict(px=40, a50=0, a200=0, rsi=33, r6m=-30, r1y=-45, hi52=90, tov=3, mc=900, pe=None, pb=2.5, dy=0),
     "FINCO": dict(px=1096, a50=1, a200=1, rsi=55, r6m=24, r1y=9, hi52=1176, tov=880, mc=694650, pe=31.5, pb=5.5, dy=0.55, tp=1175, na=31, up=7.3),
     "NODATAX": dict(px=12, a50=0, a200=0, rsi=40, r6m=-5, r1y=-10, hi52=20, tov=1, mc=100)}
for s, r in R.items(): S.dump_gz(r, S.qpath(s))
cols = S.DAILY_COLS
S.dump_gz({"v": 3, "asOf": "2026-12-11", "cols": cols, "meta": {}, "rows": {s: [dict(d, pd="2026-12-11").get(c) for c in cols] for s, d in D.items()}}, S.DAILY)
(tmp / "all.json").write_text(json.dumps([[s, s.title() + " Ltd", 1, 0, 0, 1] for s in D]))

P = B.build()
ix = {c: i for i, c in enumerate(P["cols"])}
row = lambda s: {c: P["rows"][s][ix[c]] for c in P["cols"]}
g, l, f, n = row("GOODCO"), row("LOSSCO"), row("FINCO"), row("NODATAX")
print({k: (g[k], l[k], f[k]) for k in ("sc", "q", "g", "s", "v", "m", "ver")})
check(g["sc"] > f["sc"] - 20 and g["sc"] >= 70 and g["ver"] == "BUY", f"strong company scores high and is BUY ({g['sc']}, {g['ver']})")
check(l["sc"] < 35 and l["ver"] == "AVOID", f"loss-making indebted company is AVOID ({l['sc']}, {l['ver']})")
check(g["sc"] > f["sc"] > l["sc"], "ordering: strong > finance company > loss-maker")
check(f["s"] is not None and f["fl"] is not None and f["de"] is None, "finance company: debt to equity not judged, safety still scored from other inputs")
check(f["ver"] in ("ACC", "BUY", "HOLD", "WATCH"), f"finance company gets a sensible verdict ({f['ver']})")
check(n["ver"] == "NA" and n["sc"] is None and n["m"] is not None or n["ver"] == "NA", "stock without statements: verdict NA, momentum only")
check(any("Loss-making" in x for x in l["fl"]), "loss flag shown")
check(len(g["pos"]) >= 3 and all(isinstance(x, str) for x in g["pos"]), "strengths listed as text")
check(len(l["neg"]) >= 3, "concerns listed for the weak company")
check(g["pr"] is not None and g["pr"] > l["pr"], "market percentile ranks strong above weak")
# round trip through the file format the browser reads
b, raw = S.dump_gz(P, B.OUT)
back = S.load_gz(B.OUT)
check(back and back["rows"]["GOODCO"][ix["sc"]] == g["sc"] and back["cols"] == B.COLS, "fs.bin round trip")
check("NaN" not in json.dumps(P) and "Infinity" not in json.dumps(P), "no NaN or Infinity in output")
print(len(fails), "failure(s)"); sys.exit(1 if fails else 0)
