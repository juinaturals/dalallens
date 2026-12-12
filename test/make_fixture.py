"""Build a small compressed store with the mock Yahoo, for test_ui.mjs. Usage: python make_fixture.py OUTDIR"""
import json, os, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
os.environ.update(DL_PUBLIC=str(out), DL_TODAY="2026-12-12", DL_UNIVERSE=str(out / "none.csv"))
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE.parent / "scripts"))
import mock_yf; sys.modules["yfinance"] = mock_yf
mock_yf.RATE_LIMIT_SYMS.add("PENDING1")
SYMS = ["MCX", "M&M", "RELIANCE", "NODATAX", "PENDING1"]
(out / "all.json").write_text(json.dumps([[s, s + " Ltd", 100, 0, 0, 1] for s in SYMS]))
(out / "calendar.json").write_text(json.dumps([{"s": "MCX", "d": "2027-01-20"}]))
import time; time.sleep = lambda x: None
import fetch_details, fetch_daily, build_scores
fetch_details.main(["2", "--workers", "2"]); fetch_daily.main(["0"]); build_scores.main()
