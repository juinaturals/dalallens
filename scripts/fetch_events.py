"""Upcoming results: dates and analyst expectations -> public/calendar.json"""
import csv, json, urllib.request, datetime as dt
import yfinance as yf

today, out = dt.date.today(), {}
for r in csv.DictReader(open("universe.csv")):
    try:
        c = yf.Ticker(r["symbol"] + ".NS").calendar or {}
        d = [x for x in c.get("Earnings Date", []) if x >= today]
        if d:
            out[r["symbol"]] = {"s": r["symbol"], "n": r["name"], "d": str(d[0]), "eps": c.get("Earnings Average"), "rev": c.get("Revenue Average")}
    except Exception as e:
        print(r["symbol"], e)
try:  # board meeting dates announced on BSE
    q = urllib.request.Request("https://api.bseindia.com/BseIndiaAPI/api/Corpforthresults/w", headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.bseindia.com/"})
    for x in json.load(urllib.request.urlopen(q, timeout=60)):
        s = x.get("short_name", "").strip()
        d = str(dt.datetime.strptime(x["meeting_date"], "%d %b %Y").date())
        out.setdefault(s, {"s": s, "n": x.get("Long_Name", s), "eps": None, "rev": None})["d"] = d
except Exception as e:
    print("BSE calendar", e)
json.dump(sorted(out.values(), key=lambda x: x["d"]), open("public/calendar.json", "w"), default=float)
print(len(out), "upcoming")
