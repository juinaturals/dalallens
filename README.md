# DalalLens

NSE stock analysis portal for **dalallens.juinaturals.com**, built the same way as Jui Naturals: a Cloudflare Worker deployed from GitHub with Wrangler.

> For analysis and education only. Not investment advice. Not SEBI registered. Data may be delayed or wrong.

## How it works

- `public/index.html` is the portal (screener, signals, portfolio, sectors, stock detail charts).
- `public/data.json` holds daily fundamentals, scores and signals. A GitHub Action (`scripts/fetch_data.py`, yfinance) rebuilds it at 17:00 IST on weekdays and commits it; Cloudflare then redeploys automatically.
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
- Stocks outside the daily list get technicals only (no PE, ROE, growth or quality score).
- Promoter holding is Yahoo's insider figure; promoter changes are not tracked.
- Signals are rules that surface candidates for your own research and fail often.
- For true real-time ticks, use a broker API (Zerodha Kite Connect, Upstox, Angel One).

## Next ideas

KV-backed login so portfolios sync across devices, price alerts to WhatsApp or Telegram (same pattern as your OTP code), NSE bulk and block deals, FII/DII flows, signal backtesting.
