"""Every NSE-listed equity: price, day change, 6-month return -> public/all.json"""
import io, json, urllib.request
import pandas as pd, yfinance as yf

req = urllib.request.Request("https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv", headers={"User-Agent": "Mozilla/5.0"})
df = pd.read_csv(io.BytesIO(urllib.request.urlopen(req, timeout=60).read()))
df.columns = [c.strip() for c in df.columns]
names = dict(zip(df["SYMBOL"], df["NAME OF COMPANY"]))
syms, out = list(names), []
for i in range(0, len(syms), 100):
    part = syms[i:i + 100]
    try:
        close = yf.download([s + ".NS" for s in part], period="1y", auto_adjust=True, progress=False)["Close"]
    except Exception as e:
        print(e); close = pd.DataFrame()
    for s in part:
        c = close[s + ".NS"].dropna() if s + ".NS" in close else []
        row = [s, names[s], None, None, None, None]
        if len(c) > 1:
            row[2], row[3] = round(float(c.iloc[-1]), 2), round(float(c.iloc[-1] / c.iloc[-2] - 1) * 100, 2)
        if len(c) > 126:
            row[4] = round(float(c.iloc[-1] / c.iloc[-126] - 1) * 100, 1)
        if len(c) >= 200:
            row[5] = int(c.iloc[-1] > c[-200:].mean())
        out.append(row)
json.dump(out, open("public/all.json", "w"), separators=(",", ":"))
print(len(out), "stocks")
