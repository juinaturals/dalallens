"""Stage 2 tests: both bhavcopy layouts, EQ filtering, delisting and corporate-action flags. Offline, with fixtures."""
import datetime as dt, gzip, json, sys, tempfile, zipfile, io
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import bhav_universe as B

fails = 0
def check(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m); fails += 0 if c else 1

NEW = ("TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty,Rmks,Rsvd1,Rsvd2,Rsvd3,Rsvd4\n"
       "2024-07-08,2024-07-08,CM,NSE,STK,1,INE1,ITC,EQ,,,,,,400,405,398,402,402,400,,,,,1000,,,,,,,,,\n"
       "2024-07-08,2024-07-08,CM,NSE,STK,2,INE2,ITC,BE,,,,,,50,50,50,50,50,50,,,,,10,,,,,,,,,\n")
OLD = ("SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,TOTALTRADES,ISIN\n"
       "OLDCO,EQ,10,11,9,10.5,10.5,10,1000,10000,08-JUL-2024,10,INE9\n"
       "OLDCO,BE,10,11,9,10.2,10.2,10,100,1000,08-JUL-2024,2,INE9\n")

# 1. Both layouts read the EQ rows only, and the layout is detected from the header.
check(B.parse_csv(NEW) == {"ITC": 402.0}, "new layout: EQ rows only, ClsPric used")
check(B.parse_csv(OLD) == {"OLDCO": 10.5}, "old layout: EQ rows only, CLOSE used")
check(B.url_for(dt.date(2024, 7, 5)).startswith("https://archives.nseindia.com/content/historical/EQUITIES/2024/JUL/cm05JUL2024bhav"), "old-format URL before the switch")
check("BhavCopy_NSE_CM_0_0_0_20240708_F_0000" in B.url_for(dt.date(2024, 7, 8)), "new-format URL from the switch date")

# 2. A zipped file parses the same way.
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w") as z: z.writestr("cm08JUL2024bhav.csv", OLD)
check(B.parse_day(buf.getvalue()) == {"OLDCO": 10.5}, "zipped bhavcopy is read")

# 3. Build over a range with holidays and a failed day; weekends are skipped.
def fake(d):
    if d == dt.date(2024, 1, 2): raise RuntimeError("timeout")            # failed day
    if d == dt.date(2024, 1, 3): return None                              # holiday
    if d.weekday() >= 5: raise AssertionError("weekend should not be fetched")
    closes = "SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,TOTALTRADES,ISIN\n"
    closes += f"KEEP,EQ,1,1,1,{100 if d.day == 1 else 150},1,1,1,1,x,1,i\n"   # +50% on Jan 1 -> flagged
    if d.day == 4: closes += "GONE,EQ,5,5,5,5,5,5,1,1,x,1,i\n"              # traded on Jan 4 only
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z: z.writestr("f.csv", closes)
    return buf.getvalue()
series, failed = B.build(dt.date(2024, 1, 1), dt.date(2024, 1, 5), fake, pause=0)
check(failed == ["2024-01-02"], "a failed day is listed for a re-run")
check(sorted(series["KEEP"]) == ["2024-01-01", "2024-01-04", "2024-01-05"], "KEEP is on every trading day in the range")
check(set(series) == {"KEEP", "GONE"}, "both symbols found")

# 4. Outputs: delisting, first and last dates, and the corporate-action flag.
out_series = {"KEEP": {"2024-01-01": 100.0, "2024-01-04": 150.0, "2024-08-30": 150.0},   # still trading at the end date
              "GONE": {"2024-01-04": 5.0}}                                                 # last trade in January
with tempfile.TemporaryDirectory() as d:
    idx = B.write_outputs(out_series, dt.date(2024, 9, 1), Path(d))
    check(idx["GONE"]["delisted"] is True and idx["GONE"]["last"] == "2024-01-04", "a stock with no trade for 30 days is marked delisted")
    check(idx["KEEP"]["delisted"] is False and idx["KEEP"]["first"] == "2024-01-01", "a stock still trading is not marked delisted")
    check(idx["KEEP"]["possibleCorporateAction"] == ["2024-01-04"], "a 50% one-day move is flagged, not removed")
    with gzip.open(Path(d) / "bhav" / "K" / "KEEP.json.gz", "rt") as f:
        check(json.load(f)["closes"][0] == ["2024-01-01", 100.0], "per-stock file keeps the raw closes")

print("0 failure(s)" if not fails else f"{fails} failure(s)")
sys.exit(1 if fails else 0)
