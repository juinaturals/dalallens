# DalalLens

NSE stock analysis portal for **dalallens.juinaturals.com**, built the same way as Jui Naturals: a Cloudflare Worker deployed from GitHub with Wrangler.

> For analysis and education only. Not investment advice. Not SEBI registered. Data may be delayed or wrong.

## How it works

- `public/index.html` is the portal (screener, signals, portfolio, sectors, stock detail charts).
- `public/data.json` holds daily fundamentals, scores and signals for the 36-stock scored list. A GitHub Action (`scripts/fetch_data.py`, yfinance) rebuilds it at 17:00 IST on weekdays and commits it; Cloudflare then redeploys automatically.
- `worker.js` serves the site and a live API: `/api/quotes` (prices about 15 min delayed, plus Nifty, Bank Nifty, Sensex, VIX) and `/api/stock/SYMBOL` (technical analysis of any NSE stock).
- `npm run build` copies `public/` to `dist/`, like the storefront.

## Deploy (same as juinaturals)

1. Create a **new GitHub repo** (for example `juinaturals/dalallens`) and upload everything in this folder, keeping `.github/`.
2. In GitHub: **Settings > Actions > General > Workflow permissions > Read and write**.
3. In Cloudflare: **Workers & Pages > Create > Import a repository**, pick the new repo, branch `main`, repository root.
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
4. `wrangler.jsonc` already attaches the custom domain `dalallens.juinaturals.com`. This needs juinaturals.com to be a zone in the same Cloudflare account. If the deploy complains that a DNS record for that hostname already exists, delete that record and redeploy, or remove the `routes` block and add the domain under **Settings > Domains & Routes** instead.
5. In GitHub **Actions > Update market data > Run workflow** once. It commits `public/data.json`, Cloudflare redeploys, and the portal fills with data.
6. Test `https://dalallens.juinaturals.com/` and `/api/health`.

No secrets, KV namespace or `ADMIN_PIN` are needed. This does not touch the juinaturals Worker.

## Company details for every stock (compressed, two tiers)

The **Company details** card on every stock page now has data for all listed stocks (about 2,650), not only the scored list. It is stored compressed and unpacked in the browser (`DecompressionStream`, no library), so the repo and the Cloudflare upload stay small.

| Tier | File | Holds | Refreshed |
|---|---|---|---|
| Quarterly | `public/dq/SYMBOL.bin` (one gzip JSON per stock) | up to 12 quarters with YoY and QoQ, 5 years of income statement, balance sheet and cash flow, ratios, every dividend and split, holders, profile | only when the company reports (see below) |
| Daily | `public/dd.bin` (one gzip table, all stocks) | close, 1-day change, 52-week range, 1m/6m/1y returns, RSI, 50/200-day position, volume, traded value, **PE, PB, market cap, dividend yield**, analyst targets and consensus, beta, results date, data status | every weekday |
| Manifest | `public/dm.json` | dates and counts (uncompressed, tiny) | every weekday |

PE, PB, market cap and yield are recalculated every day from that day's close and the per-share figures in the quarterly tier (PE = close divided by the last four quarters' EPS). Analyst columns come from Yahoo on a rolling basis inside a 12-minute budget, shortlist first.

**When a stock is refetched in the quarterly tier** (`scripts/fetch_details.py`):

1. Never fetched: first full load. It resumes where it stopped, so it can take more than one run.
2. Its results date (from `calendar.json`, remembered for 12 days after it passes) has gone by and the file is older than that date. If Yahoo has not published the new quarter yet it is retried daily until it appears or 12 days pass.
3. Safety nets: the latest quarter held is older than SEBI's deadline allows (checked weekly), no quarters at all (monthly), or the file is over 100 days old.
4. Yahoo returned nothing last time: retried after 3, then 14, then 30 days. The page says so instead of showing an empty card.

A normal night therefore fetches only the companies that reported. File names replace unsafe characters (`M&M` is `M_26M.bin`); the same rule is in `scripts/dlstore.py` and `public/v46.js`.

**Load every stock in one go:** GitHub > Actions > **Backfill company details** > Run workflow (default 300 minutes, 6 parallel requests). It skips stocks already saved, so run it again if it stops early. If you skip this, the nightly run fills the gaps over a few nights and the card says how far along it is.

```sh
npm run test:details    # needs python3 with pandas and numpy; uses a mock Yahoo, no network
```

The old `public/details/*.json` files are no longer read; the workflows delete them on the next run.

## Research view for every stock (v48)

`scripts/build_scores.py` reads the saved statements (`public/dq`) and the daily table (`public/dd.bin`) and writes `public/fs.bin`: for every stock a 0 to 100 score, five sub-scores (Quality 25%, Growth 25%, Safety 15%, Value 20%, Momentum 15%), a verdict (Buy candidate, Accumulate, Good business: wait, Hold, Weak, Avoid, Not enough data), short, medium and long-term readings, the numbers behind them, and plain-English strengths and concerns. It needs no network and runs after the daily table in both workflows.

- **Stock page:** a "Research view" card under the Decision heading, for any stock.
- **Research tab** (More menu): rank and filter all stocks by score, sector, size, liquidity, verdict or style (quality, growth, cheap and sound, low risk, dividend payers, strong trend).
- **Ideas tab:** the 12 best liquid Buy or Accumulate names from this table are added to the candidates, with their company factors, so Ideas is no longer limited to the 36 scored stocks.
- Banks and finance companies are not judged on debt to equity or operating margin. Loss-making, negative net worth and thinly traded stocks are capped or reduced. A sub-score needs at least two inputs.
- These are fixed rules. They are not back-tested and are not investment advice.

```sh
python3 test/test_scores.py
```

### Quarterly table

The Quarterly results card is now one table: a row per line item (revenue, YoY, operating profit, margin, net profit, YoY, QoQ, EPS, debt, then every other line Yahoo returned) and a column per quarter, with a last-four-quarters column. When Yahoo omits EPS, it is net profit divided by average shares (marked). Banks and finance companies have no operating profit in Yahoo; the table shows revenue after interest instead. Files saved before this change are refreshed gradually by the nightly run (oldest first), or all at once with **Backfill company details** and "Refetch every stock" set to true.

## Ideas tab

**Ideas** ranks stocks to buy for three horizons (Swing, Positional, Long term). Each idea shows a 0 to 100 conviction score, a buy zone, a stop, two targets and how many shares to buy.

- **Score**: weighted blend of trend (daily/weekly/monthly), reversal or pullback setup, reward-to-risk, strength against Nifty, and, where `data.json` has them, company quality, growth and value. Weights differ per horizon (see `WT` in `public/v42.js`). Missing factors are dropped and the rest re-weighted. Tap "Why this score" on a card to see the bars.
- **Adjustments**: lower in a weak Nifty trend, within 7 days of results, or when reward is thin. Excluded: results red flags, thinly traded stocks (under ₹5 crore a day), and downtrends on the chart that matters for the horizon.
- **Universe**: the stocks in `data.json` (company scores) plus the 16 best liquid A/B setups from `reversals.json` (chart only, capped at 64, never "Strong", not used for Long term).
- **Size**: Swing and Positional size by risk (capital x risk % / distance to stop), halved in a weak market and cut for volatile stocks, and limited by your "My rules" in My Analysis (max per stock and per sector). Long term uses 2 to 4% of capital in three parts.
- **What to do now**: combines the same TRIM / EXIT / ADD logic as My Analysis, results-date warnings and the best buy-now ideas.
- **Track this idea** saves the idea in your browser and later shows the change since, with a stop/target status from the latest price. This is the only real test of the score, because it has not been back-tested.

## More menu

The phone "More" sheet is drawn above the bottom bar (`.ov{z-index:55}`) and scrolls inside itself, so the last row can no longer be covered. The bar holds Pulse, Portfolio, Ideas and Stocks; every other tool, including Reversals, Compare and Tax, is in More.

## Import your portfolio

In the **Portfolio** tab, upload either:

- **A CSV** from your broker (Zerodha, Groww, Upstox and similar). It works immediately, with no setup. Company names are matched to NSE symbols automatically.
- **A screenshot** of your holdings. This needs one optional setup step in Cloudflare (**Worker > Settings > Variables and Secrets**):
  - `ANTHROPIC_API_KEY` (secret): your Anthropic API key, used only to read the image.
  - `OCR_PASSCODE` (secret, recommended): a passcode the site asks for once, so strangers cannot use your key.

  Or from a terminal: `npx wrangler secret put ANTHROPIC_API_KEY`.

Either way you review and edit the rows before they are added. Portfolios are stored in your own browser only.

The **Tax** tool is in **More → Tax**. Import dated tradebooks (select multiple files together) to build a FIFO capital-gains ledger, or add a Zerodha Tax P&L workbook for broker-reported totals. The ledger can estimate tax for eligible listed-equity delivery trades and show an incremental estimate beside sell recommendations. Trade sheets must include the complete dated purchase history; unmatched sales are flagged. This is not a filing-ready return and does not model other income, deductions, carry-forward losses, corporate actions, surcharge or brokerage. Reconcile with your broker's annual tax report and a tax professional.

## If the stock list looks empty

The list and signals come from `public/data.json`, which the GitHub Action creates. Until it has run, the portal builds a live technical analysis of the stocks in `universe.csv` on every visit (takes about a minute and says so at the top). Result performers, rebounds and red flags need fundamentals, so they appear only after the Action has run. Check **GitHub > Actions > Update market data**: it must have run once, and workflow permissions must be *Read and write*.

## Local test

```sh
npm run build
npm test
npx wrangler dev
```

## Add more stocks

Edit `universe.csv` (`symbol,name,sector`, NSE symbols without `.NS`). Anyone can also type any NSE symbol into "Analyse any NSE stock" in the Screener tab (technicals only; remembered in their browser).

## Known limits

- Yahoo Finance is free and unofficial: prices are about 15 minutes delayed and can occasionally fail. Failed stocks are listed in `data.json`.
- The older scored list and signals still use the 36 stocks in `data.json`. Every other stock gets the full details card and the new Research view (score, verdict, reasons), but not the older chart signals.
- Yahoo has no statements for some stocks (new listings, SME, suspended). Those show a plain message and are retried.
- The browser must support `DecompressionStream` (Chrome and Edge 80+, Safari 16.4+, Firefox 113+).
- Promoter holding is Yahoo's insider figure; promoter changes are not tracked.
- Signals are rules that surface candidates for your own research and fail often.
- For true real-time ticks, use a broker API (Zerodha Kite Connect, Upstox, Angel One).

## Next ideas

KV-backed login so portfolios sync across devices, price alerts to WhatsApp or Telegram (same pattern as your OTP code), NSE bulk and block deals, FII/DII flows, signal backtesting.

## AI research (optional)

The My Analysis tab can ask an AI model to review your portfolio. The key is kept on the server, never in the browser.

- `AI_PROVIDER` (variable, optional): `anthropic` (default) or `gemini`.
- `ANTHROPIC_API_KEY` (secret, needed when AI_PROVIDER is `anthropic`): your Anthropic API key. Add it with `npx wrangler secret put ANTHROPIC_API_KEY`.
- `GEMINI_API_KEY` (secret, needed when AI_PROVIDER is `gemini`): your Google Gemini API key. Add it with `npx wrangler secret put GEMINI_API_KEY`.
- `AI_PASSCODE` (secret, recommended): a passcode the site asks for once per browser session, so strangers cannot spend your key. If not set, `OCR_PASSCODE` is used.
- `AI_MODEL` (variable, optional): model name. Defaults: `claude-sonnet-5-5` for Anthropic, `gemini-2.5-flash` for Gemini.
- `AI_DAILY_CAP` (variable, optional): maximum AI answers per day across all visitors. Default 40.

Each request sends only the summary shown under "See exactly what would be sent" in My Analysis, and only after the user ticks the consent box.
