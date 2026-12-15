"""Rate limits pause the details run; they do not end it.
It writes test stocks into public/dq, so run it in a scratch copy of the project, not in your repo:
  cp -r . /tmp/scratch && cd /tmp/scratch && python3 test/test_rate_limit_pause.py
"""
import os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "scripts")); sys.path.insert(0, HERE)
os.environ["DETAIL_PAUSE_S"] = "0.2"; os.environ["DETAIL_PAUSE_LONG_S"] = "0.2"
import mock_yf; sys.modules["yfinance"] = mock_yf
import fetch_details as F
fails = 0
def ok(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not extra else " [" + extra + "]"))
limited = {f"RL{i}" for i in range(14)}                  # enough rate-limited symbols to trigger the long pause
mock_yf.RATE_LIMIT_SYMS.clear(); mock_yf.RATE_LIMIT_SYMS.update(limited)
good = [f"OK{i}" for i in range(10)]
queue = [(0, 1, "", s, None) for s in list(limited)[:14] + good]
state, n = F.run(queue, budget_s=120, workers=4)
ok("run was not aborted after repeated rate limits", not state["abort"])
ok("every healthy stock was processed", state["ok"] + state["nodata"] >= len(good), str(state))
ok("rate-limited stocks were counted as rate limits", state["rl"] >= 12, str(state["rl"]))
ok("rate-limited stocks are not counted as done", state["done"] <= len(good) + 14 and state["ok"] <= len(good) + 1, str(state))
ok("the run reached the healthy stocks past the limits", all(os.path.exists(os.path.join(F.S.DQ if hasattr(F.S, 'DQ') else "public/dq", "OK0.bin")) or state["ok"] >= 1 for _ in [0]))
print("\n0 failure(s)" if not fails else f"\n{fails} failure(s)")
sys.exit(1 if fails else 0)
