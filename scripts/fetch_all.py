"""Every NSE and BSE listed equity: price, day change, 6-month return -> public/all.json"""
import io, json, urllib.request
import pandas as pd, yfinance as yf

req = urllib.request.Request("https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv", headers={"User-Agent": "Mozilla/5.0"})
df = pd.read_csv(io.BytesIO(urllib.request.urlopen(req, timeout=60).read()))
df.columns = [c.strip() for c in df.columns]
names = dict(zip(df["SYMBOL"], df["NAME OF COMPANY"]))
tick = {s: s + ".NS" for s in names}
try:  # BSE-only companies
    q = urllib.request.Request("https://api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?Group=&Scripcode=&industry=&segment=Equity&status=Active", headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.bseindia.com/"})
    isin = set(df["ISIN NUMBER"])
    for x in json.load(urllib.request.urlopen(q, timeout=90)):
        if x.get("ISIN_NUMBER") not in isin:
            k = x["scrip_id"].strip() + ".BO"
            names[k], tick[k] = x["Scrip_Name"], k
except Exception as e:
    print("BSE list", e)
syms, out = list(names), []
for i in range(0, len(syms), 100):
    part = syms[i:i + 100]
    try:
        close = yf.download([tick[s] for s in part], period="1y", auto_adjust=True, progress=False)["Close"]
    except Exception as e:
        print(e); close = pd.DataFrame()
    for s in part:
        c = close[tick[s]].dropna() if tick[s] in close else []
        row = [s, names[s], None, None, None, None]
        if len(c) > 1:
            row[2], row[3] = round(float(c.iloc[-1]), 2), round(float(c.iloc[-1] / c.iloc[-2] - 1) * 100, 2)
        if len(c) > 126:
            row[4] = round(float(c.iloc[-1] / c.iloc[-126] - 1) * 100, 1)
        if len(c) >= 200:
            row[5] = int(c.iloc[-1] > c.iloc[-200:].mean())
        out.append(row)
json.dump(out, open("public/all.json", "w"), separators=(",", ":"))
print(len(out), "stocks")
