"""End-to-end test of the compressed details store against a mock Yahoo. Run: python test/test_store.py"""
import gzip, json, os, shutil, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE.parent / "scripts"))
import mock_yf
sys.modules["yfinance"] = mock_yf

tmp = Path(tempfile.mkdtemp())
os.environ["DL_PUBLIC"] = str(tmp)
os.environ["DL_TODAY"] = "2026-12-12"
os.environ["DL_UNIVERSE"] = str(tmp / "none.csv")
import dlstore as S
import fetch_details as FD
import fetch_daily as FDY

fails = []
def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

SYMS = ["MCX", "M&M", "RELIANCE", "NODATAX", "NOPRICE1", "J&KBANK"]
(tmp / "all.json").write_text(json.dumps([[s, s + " Ltd", 100, 0, 0, 1] for s in SYMS]))
(tmp / "calendar.json").write_text("[]")

# --- file names
check(S.fname("M&M") == "M_26M" and S.fname("BAJAJ-AUTO") == "BAJAJ-AUTO" and S.fname("a.b") == "A_2eB", "safe file names")

# --- first load: every stock is due (priority 0)
q = FD.build_queue(S.symbols(), S.today_ist())
check(len(q) == len(SYMS) and all(x[0] == 0 for x in q), "first run queues every stock")
FD.main(["5", "--workers", "3"])
check((tmp / "dq" / "M" / "MCX.bin").exists() and (tmp / "dq" / "M" / "M_26M.bin").exists(), "MCX and M&M files written in shard folder M")
mcx = S.load_static("MCX")
check(mcx["status"] == "ok" and len(mcx["quarterly"]) == 5 and mcx["latestQ"] == "2026-09-30", "MCX has 5 quarters, latestQ set")
check(all(k in mcx["quarterly"][0] for k in ("revenue", "netIncome", "epsDiluted", "opm", "revYoY", "profitQoQ")), "quarter row has the table columns")
check(mcx["quarterly"][0]["revYoY"] is not None and mcx["quarterly"][4]["revYoY"] is None, "YoY only where a year-earlier quarter exists")
check(set(mcx["annual"]) == {"income", "balance", "cashflow"} and "revenue" in mcx["annual"]["income"], "annual statements present")
check(mcx["annual"]["income"]["revenue"][max(mcx["annual"]["income"]["revenue"])] > 1000, "money converted to crore")
check(len(mcx["corporate"]["dividends"]) >= 10 and len(mcx["corporate"]["splits"]) == 1 and mcx["corporate"]["splits"][0][1] == 5.0, "dividends and one split from a single history call")
check(mcx["corporate"]["listed"] == "2010-01-04", "listing date")
nd = S.load_static("NODATAX")
check(nd["status"] == "nodata" and nd["misses"] == 1, "no-data stock saved as a stub")
check(S.load_static("NOPRICE1")["status"] == "ok", "stock without a price still gets details")

# --- second run: nothing due, and nothing rewritten
before = {p.name: p.read_bytes() for p in (tmp / "dq").rglob("*.bin")}
q = FD.build_queue(S.symbols(), S.today_ist())
check(len(q) == 0, "second run: nothing due")

# --- compression
raw = len(json.dumps(mcx, separators=(",", ":")).encode()); gz = (tmp / "dq" / "M" / "MCX.bin").stat().st_size
check(gz < raw * 0.5, f"compressed size {gz} B vs raw {raw} B")

# --- daily table
FDY.main(["0", "--workers", "2"])
d = S.load_daily()
check(d["cols"] == S.DAILY_COLS and "MCX" in d["rows"] and "NOPRICE1" not in d["rows"], "daily table has priced stocks only")
r = S.daily_row(d, "MCX")
check(r["st"] == "ok" and r["px"] and r["hi52"] >= r["px"] >= r["lo52"], "price columns sane")
eps = S.ttm_eps(mcx)
check(abs(r["pe"] - round(r["px"] / eps, 1)) < 0.11, f"PE = close / TTM EPS ({eps})")
check(abs(r["pb"] - round(r["px"] / 300, 2)) < 0.011, "PB = close / book value")
check(abs(r["mc"] - round(r["px"] * 51_000_000 / 1e7)) <= 1, "market cap = close x shares")
check(r["dy"] is not None and r["dy"] >= 0, "dividend yield")
check(r["tp"] == 4500.0 and r["rec"] == "buy" and r["up"] is not None, "analyst columns + upside")
check(S.daily_row(d, "NODATAX")["st"] == "nodata", "status carried for no-data stock")
check(d["meta"]["ok"] == 4 and d["meta"]["nodata"] == 1, "meta counts")
size = S.DAILY.stat().st_size
print("   daily table:", size, "bytes for", len(d["rows"]), "stocks")

# --- PE changes with price but the saved EPS does not need refetching
rec2 = json.loads(json.dumps(mcx)); 
v1 = FDY.valuation(4000.0, rec2, S.today_ist()); v2 = FDY.valuation(2000.0, rec2, S.today_ist())
check(v1["pe"] == 2 * v2["pe"], "PE moves with the day's price")


# --- analyst rotation (separate run, with a budget)
calls0 = mock_yf.CALLS["info"]
FDY.main(["1", "--workers", "2"])
d = S.load_daily(); r = S.daily_row(d, "MCX")
check(mock_yf.CALLS["info"] > calls0 and r["an"] == "2026-12-12" and r["tp"] == 4500.0, "analyst rotation refreshed and dated")

# --- download layouts: multi-ticker, single-ticker MultiIndex, old flat columns
import pandas as pd, numpy as np
idx = pd.bdate_range(end="2026-12-11", periods=260)
base = pd.DataFrame({"Close": np.linspace(100, 200, 260), "High": np.linspace(101, 201, 260), "Low": np.linspace(99, 199, 260), "Volume": np.full(260, 1e5)}, index=idx)
flat = base.copy()
multi1 = base.copy(); multi1.columns = pd.MultiIndex.from_product([base.columns, ["ABC.NS"]])
swapped = multi1.swaplevel(axis=1)
for name, df in (("flat", flat), ("single MultiIndex", multi1), ("ticker-first MultiIndex", swapped)):
    st = FDY.price_stats(FDY.field(df, "Close", "ABC.NS"), FDY.field(df, "High", "ABC.NS"), FDY.field(df, "Low", "ABC.NS"), FDY.field(df, "Volume", "ABC.NS"))
    check(bool(st) and st["px"] == 200.0 and st["hi52"] == 201.0 and st["a200"] == 1 and st["tov"] > 0, f"price stats from {name} download")

# --- results trigger
(tmp / "calendar.json").write_text(json.dumps([{"s": "MCX", "d": "2026-12-10"}]))
m = S.load_static("MCX"); m["fetched"] = "2026-12-05T10:00:00+00:00"; S.dump_gz(m, S.qpath("MCX"))
q = FD.build_queue(S.symbols(), S.today_ist())
check([x[3] for x in q] == ["MCX"] and q[0][0] == 1, "results date passed and file older => priority 1")
mock_yf.LATEST_Q = "2026-12-31"                      # Yahoo publishes the new quarter
FD.main(["5", "--workers", "2"])
check(S.load_static("MCX")["latestQ"] == "2026-12-31", "refetched after results; new quarter present")
check(FD.build_queue(S.symbols(), S.today_ist()) == [], "no repeat once new quarter is saved")
mock_yf.LATEST_Q = "2026-09-30"

# --- Yahoo has not published yet: retry daily
rec = S.load_static("RELIANCE"); rec["fetched"] = "2026-12-11T10:00:00+00:00"; rec["latestQ"] = "2026-06-30"
check(FD.priority(rec, "2026-12-10", S.today_ist()) == 1, "retry daily while the quarter is still missing")
check(FD.priority(rec, "2026-11-20", S.today_ist()) is None, "results date older than 12 days and fetched yesterday: back to the weekly rule")

# --- safety nets
import datetime as dt
t = S.today_ist()
fresh = {"v": S.SCHEMA, "status": "ok", "fetched": "2026-12-01T00:00:00+00:00", "latestQ": "2026-09-30"}
old_schema = dict(fresh, v=S.SCHEMA - 1)
check(FD.priority(old_schema, None, t) == 2, "file saved before new fields were added is refreshed")
check(FD.priority(fresh, None, t) is None, "fresh file with expected quarter: not due")
check(FD.priority({**fresh, "latestQ": "2026-06-30", "fetched": "2026-12-10T00:00:00+00:00"}, None, t) is None, "stale quarter but fetched 2 days ago: wait a week")
check(FD.priority({**fresh, "latestQ": "2026-06-30", "fetched": "2026-12-01T00:00:00+00:00"}, None, t) == 2, "stale quarter, 11 days old: weekly re-check")
check(FD.priority({**fresh, "fetched": "2026-08-01T00:00:00+00:00"}, None, t) == 2, "100-day cap")
check(FD.priority({"status": "nodata", "misses": 1, "fetched": "2026-12-10T00:00:00+00:00"}, None, t) is None, "stub waits 3 days")
check(FD.priority({"status": "nodata", "misses": 1, "fetched": "2026-12-08T00:00:00+00:00"}, None, t) == 3, "stub retried after 3 days")
check(FD.priority({"status": "nodata", "misses": 3, "fetched": "2026-12-01T00:00:00+00:00"}, None, t) is None, "stub 3rd miss waits 30 days")

# --- rate limiting: no stub is written, run stops cleanly
shutil.rmtree(tmp / "dq"); mock_yf.RATE_LIMIT_SYMS.update({"MCX", "RELIANCE"})
import time as _t; _orig = _t.sleep; _t.sleep = lambda x: None
FD.main(["5", "--workers", "2"])
_t.sleep = _orig
check(S.load_static("MCX") is None and S.load_static("RELIANCE") is None, "rate-limited stocks left unwritten, not stubbed")
check(S.load_static("M&M") is not None, "other stocks still saved")

# --- determinism
mock_yf.RATE_LIMIT_SYMS.clear()
a = S.dump_gz({"x": [1, 2, 3]}, tmp / "t.bin"); b1 = (tmp / "t.bin").read_bytes(); S.dump_gz({"x": [1, 2, 3]}, tmp / "t.bin")
check(b1 == (tmp / "t.bin").read_bytes() and b1[:2] == b"\x1f\x8b", "gzip output is deterministic")

shutil.rmtree(tmp)
print("\n%d failure(s)" % len(fails)); sys.exit(1 if fails else 0)
