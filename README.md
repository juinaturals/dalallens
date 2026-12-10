# DalalLens

Free, self-updating NSE stock analysis portal. A Python script pulls data from Yahoo Finance, scores every stock, and a GitHub Action refreshes it each weekday. The site is plain static HTML hosted on GitHub Pages, so there is no server to pay for.

> For analysis and education only. Not investment advice. Not SEBI registered. Data may be delayed or wrong.

## Features

- **Screener:** presets (Top scored, Quality, Growth, Value, Momentum), PE / ROE / D/E filters, search, sortable columns, watchlist, CSV export
- **Scores (0-100):** quality, growth, value, momentum, plus a blended total
- **Signals:** result performers, rebound candidates, possibly bottoming, 52-week breakouts, golden cross, red flags
- **Stock detail:** price chart with 50 and 200-day averages, key ratios, relative strength vs Nifty
- **Portfolio:** P&L, XIRR (with buy dates), sector allocation, portfolio score, concentration and red-flag warnings. Stored only in your browser.
- **Sectors:** average score, PE, profit growth, share of stocks above the 200-day average

## Setup (10 minutes)

1. Create a new GitHub repository and upload everything in this folder (keep the structure, including `.github/`).
2. **Settings > Pages:** Source = *Deploy from a branch*, Branch = `main`, Folder = `/docs`.
3. **Settings > Actions > General > Workflow permissions:** choose *Read and write permissions*.
4. **Actions tab > Update market data > Run workflow** to fetch data the first time.
5. Open `https://<your-username>.github.io/<repo-name>/`.

It then refreshes automatically at 17:00 IST on weekdays.

## Run locally

```bash
pip install -r requirements.txt
python scripts/fetch_data.py
cd docs && python -m http.server 8000   # open http://localhost:8000
```

## Add more stocks

Edit `universe.csv` (`symbol,name,sector`) using NSE symbols without the `.NS` suffix. Around 100 to 200 stocks is fine; the script waits 0.6s between stocks to stay polite, so large lists take longer.

## Known limits

- Yahoo Finance via `yfinance` is unofficial and can break or rate-limit. Failed symbols are listed in `data.json`.
- Quarterly growth uses Yahoo's last 4-5 quarters. If unavailable it falls back to Yahoo's growth fields, and some stocks will show blanks.
- "Promoter" uses Yahoo's insider holding, which can differ from NSE shareholding patterns. Promoter holding *change* is not included yet.
- Signals are rule-based and fail often. Treat them as a shortlist for your own research.
- For serious reliability, swap `fetch_data.py` for a broker API (Zerodha Kite, Upstox, Angel One) or a licensed data vendor. The frontend only needs the `data.json` format.

## Ideas to extend

- NSE bulk/block deals and FII/DII flows
- Backtesting the signals
- Price alerts through Telegram (add a step in the workflow)
- Earnings calendar and result-date tracker
- Peer comparison and DCF calculator
