"""Once a month, record each stock's research verdict and price in public/track.json.
The portal compares later prices with these records: a forward test with no hindsight."""
import json
import dlstore as S

fs, path = S.load_gz(S.PUB / "fs.bin"), S.PUB / "track.json"
if fs and fs.get("rows"):
    daily = S.load_daily()
    snaps = json.loads(path.read_text()) if path.exists() else []
    asof = str(fs.get("asOf") or S.today_ist())[:10]
    if not snaps or snaps[-1]["date"][:7] != asof[:7]:
        i = fs["cols"].index("ver")
        picks = {}
        for sym, row in fs["rows"].items():
            px = S.daily_row(daily, sym).get("px")
            if px and row[i] != "NA":
                picks[sym] = [row[i], px]
        if picks:
            snaps.append({"date": asof, "s": picks})
            path.write_text(json.dumps(snaps[-36:], separators=(",", ":")))
            print("recorded", len(picks), "verdicts for", asof)
