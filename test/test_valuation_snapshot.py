"""Valuation archive and dq shard tests. Synthetic data only."""
import sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import dlstore as S
import snapshot_valuation as V
import shard_dq as M

fails = 0
def check(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    fails += 0 if c else 1

# Valuation archive picks the right columns, drops stocks with no price, and keeps the month.
dd = {"asOf": "2026-12-14", "cols": ["px", "chg", "pe", "pb", "mc", "nr", "rec"],
      "rows": {"ITC": [305.5, 1.0, 20.4, 5.4, 3.8e12, "2027-01-20", "buy"],
               "NOPRICE": [None, 0, None, None, None, None, None],
               "TCS": [3500.123456, 0, 28.1, 12.5, 1.2e13, None, "hold"]}}
snap = V.build(dd)
check(snap["month"] == "2026-12", "month taken from asOf")
check(set(snap["rows"]) == {"ITC", "TCS"}, "stock with no price is left out")
check(snap["rows"]["ITC"] == [305.5, 20.4, 5.4, 3800000000000.0, "2027-01-20"], "archives price, PE, PB, market cap and next results date")
check(snap["rows"]["TCS"][0] == 3500.1235, "price rounded to 4 decimals")
check(snap["cols"] == V.COLS, "column names stored with the data")

# Shard rule: letters, digits and everything else.
check(S.shard("ITC") == "I" and S.shard("3MINDIA") == "0-9" and S.shard("M&M") == "M", "shard: letter, digit, symbol with &")
check(S.shard("&ABC") == "_", "shard: symbol starting with an odd character goes to _")
check(S.qpath("ITC").parts[-2:] == ("I", "ITC.bin"), "qpath puts the file in its folder")

# Migration moves flat files into folders, and a second run changes nothing.
with tempfile.TemporaryDirectory() as d:
    q = Path(d)
    for n in ["ITC.bin", "M_26M.bin", "3MINDIA.bin"]:
        (q / n).write_bytes(b"x")
    m1, s1 = M.migrate(q)
    check(m1 == 3 and s1 == 0 and (q / "I" / "ITC.bin").exists() and (q / "M" / "M_26M.bin").exists(), "migration moves files to folders")
    m2, s2 = M.migrate(q)
    check(m2 == 0 and not list(q.glob("*.bin")), "second migration run is a no-op")

print("0 failure(s)" if not fails else f"{fails} failure(s)")
sys.exit(1 if fails else 0)
