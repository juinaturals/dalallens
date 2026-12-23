#!/usr/bin/env python3
"""DalalLens F&O pusher.

Runs on YOUR phone (Termux) or PC. It reads the NSE option chain from your own internet connection
(NSE blocks cloud servers such as GitHub and Cloudflare) and pushes it to your DalalLens Worker,
which stores it and shows it on the F&O page.

Settings (environment variables):
  DL_URL        your site, e.g. https://dalallens.juinaturals.com          (required)
  DL_PASS       the ADMIN_PASSCODE secret you set in Cloudflare           (required)
  FO_SYMBOLS    comma list, default NIFTY,BANKNIFTY,FINNIFTY
                (any F&O stock works too, e.g. NIFTY,BANKNIFTY,RELIANCE,HDFCBANK)
  FO_EVERY      seconds between pushes, default 60 (minimum 30)
  FO_EXPIRIES   how many nearest expiries to push, default 2 (1 to 3)
  FO_STRIKES    strikes to send on each side of the current price, default 60
                (keeps each push small; PCR and totals then cover those strikes)
  FO_ALWAYS=1   push even when the market is closed (for testing)
  FO_ONCE=1     push one time and stop

Data is delayed and for personal, informational use only (see NSE's terms).
"""
import datetime as dt
import os
import sys
import time

try:
    import requests
except ImportError:
    sys.exit("Missing 'requests'. Run:  pip install requests")

URL = os.environ.get("DL_URL", "").strip().rstrip("/")
PASS = os.environ.get("DL_PASS", "").strip()
SYMS = [s.strip().upper() for s in os.environ.get("FO_SYMBOLS", "NIFTY,BANKNIFTY,FINNIFTY").split(",") if s.strip()]
EVERY = max(30, int(os.environ.get("FO_EVERY", "60") or 60))
EXPIRIES = max(1, min(3, int(os.environ.get("FO_EXPIRIES", "2") or 2)))
STRIKES = max(10, min(150, int(os.environ.get("FO_STRIKES", "60") or 60)))
ALWAYS = os.environ.get("FO_ALWAYS") == "1"
ONCE = os.environ.get("FO_ONCE") == "1"
INDICES = {"NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50"}
UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"
BASE = "https://www.nseindia.com"


def log(msg):
    print(dt.datetime.now().strftime("%H:%M:%S"), msg, flush=True)


def market_window():
    """True from 09:00 to 15:40 IST, Monday to Friday (NSE holidays are not known here; the data just stays the same)."""
    ist = dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)
    m = ist.hour * 60 + ist.minute
    return ist.weekday() < 5 and 540 <= m <= 940


class Nse:
    """NSE needs the cookies from its normal pages before its data calls answer."""

    def __init__(self):
        self.s = None
        self.t = 0.0

    def session(self, force=False):
        if self.s and not force and time.time() - self.t < 240:
            return self.s
        s = requests.Session()
        s.headers.update({"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
        s.get(BASE + "/", headers={"Accept": "text/html,application/xhtml+xml"}, timeout=20)
        s.get(BASE + "/option-chain", headers={"Accept": "text/html,application/xhtml+xml"}, timeout=20)
        self.s, self.t = s, time.time()
        return s

    def get(self, path, params=None):
        for attempt in (1, 2):
            try:
                s = self.session(force=(attempt == 2))
                r = s.get(BASE + path, params=params, timeout=25, headers={
                    "Accept": "application/json, text/plain, */*",
                    "Referer": BASE + "/option-chain",
                    "X-Requested-With": "XMLHttpRequest",
                })
                if r.status_code == 200:
                    try:
                        return r.json()
                    except ValueError:
                        pass  # an HTML or empty page instead of data: retry once with fresh cookies
                elif r.status_code in (401, 403):
                    log("NSE answered %s for %s%s" % (r.status_code, path, " (blocked? try mobile data or another Wi-Fi)" if attempt == 2 else ""))
            except requests.RequestException as e:
                log("network problem: %s" % str(e)[:100])
            time.sleep(1.5)
        return None


def has_rows(j):
    return bool(j) and isinstance(j.get("records"), dict) and bool(j["records"].get("data"))


def fetch_symbol(nse, sym):
    """Returns a list of raw NSE answers for this symbol (one per expiry on the newer API, one in total on the older)."""
    is_index = sym in INDICES
    out = []
    info = nse.get("/api/option-chain-contract-info", {"symbol": sym})
    exps = (info or {}).get("expiryDates") or []
    for e in exps[:EXPIRIES]:
        j = nse.get("/api/option-chain-v3", {"type": "Indices" if is_index else "Equity", "symbol": sym, "expiry": e})
        if has_rows(j):
            out.append(j)
    if out:
        return out
    j = nse.get("/api/option-chain-indices" if is_index else "/api/option-chain-equities", {"symbol": sym})
    if has_rows(j):
        rec = j["records"]
        keep = (rec.get("expiryDates") or [])[:EXPIRIES]
        if keep:  # the older answer holds every expiry; send only the nearest few
            rec["data"] = [d for d in rec["data"] if d.get("expiryDate") in keep]
        return [{"records": {k: rec[k] for k in ("data", "timestamp", "underlyingValue", "expiryDates") if k in rec}}]
    return []


LEG_KEYS = ("openInterest", "changeinOpenInterest", "totalTradedVolume", "impliedVolatility", "lastPrice", "change", "underlyingValue")


def slim(raw):
    """Keep only what the portal uses, and only the strikes near the current price (about 30 KB instead of 300 KB)."""
    rec = raw["records"]
    rows = rec["data"]
    spot = rec.get("underlyingValue") or next((d["CE"]["underlyingValue"] for d in rows if isinstance(d.get("CE"), dict) and d["CE"].get("underlyingValue")), 0)
    by = {}
    for d in rows:
        by.setdefault(d.get("expiryDate") or d.get("expiryDates"), []).append(d)
    out = []
    for exp, lst in by.items():
        lst = sorted(lst, key=lambda d: abs((d.get("strikePrice") or 0) - spot))[: 2 * STRIKES + 1]
        for d in lst:
            row = {"strikePrice": d.get("strikePrice"), "expiryDate": exp}
            for side in ("CE", "PE"):
                if isinstance(d.get(side), dict):
                    row[side] = {k: d[side][k] for k in LEG_KEYS if k in d[side]}
            out.append(row)
    return {"records": {"timestamp": rec.get("timestamp"), "underlyingValue": spot, "data": out}}


def push(items):
    r = requests.post(URL + "/api/fo/push", json={"items": items}, headers={"x-passcode": PASS}, timeout=45)
    return r.status_code, r.text[:300]


def cycle(nse):
    items = []
    for sym in SYMS:
        raws = fetch_symbol(nse, sym)
        if not raws:
            log("%s: no data from NSE" % sym)
            continue
        items.extend({"symbol": sym, "raw": slim(raw)} for raw in raws)
        time.sleep(1.2)  # be gentle with NSE
    if not items:
        return False
    code, body = push(items)
    if code == 200:
        log("pushed %s (%d answers)" % (",".join(sorted({i["symbol"] for i in items})), len(items)))
        return True
    log("Worker said %s: %s" % (code, body))
    if code in (401, 501):
        log("Check DL_PASS (it must equal the ADMIN_PASSCODE secret in Cloudflare).")
    return False


def main():
    if not URL or not PASS:
        sys.exit("Set DL_URL and DL_PASS first. Example:\n  export DL_URL=https://dalallens.juinaturals.com\n  export DL_PASS='your ADMIN_PASSCODE'")
    log("F&O pusher started: %s every %ss -> %s" % (",".join(SYMS), EVERY, URL))
    nse, fails = Nse(), 0
    while True:
        if ALWAYS or ONCE or market_window():
            ok = cycle(nse)
            fails = 0 if ok else fails + 1
            if fails >= 3:
                log("3 failed rounds in a row. Waiting 5 minutes before trying again.")
                time.sleep(300)
                fails = 0
                nse.session(force=True)
        else:
            log("market closed; waiting (set FO_ALWAYS=1 to push anyway)")
            time.sleep(300)
            continue
        if ONCE:
            return
        time.sleep(EVERY)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nstopped")
