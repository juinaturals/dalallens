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

## Import your portfolio

In the **Portfolio** tab, upload either:

- **A CSV** from your broker (Zerodha, Groww, Upstox and similar). It works immediately, with no setup. Company names are matched to NSE symbols automatically.
- **A screenshot** of your holdings. This needs one optional setup step in Cloudflare (**Worker > Settings > Variables and Secrets**):
  - `ANTHROPIC_API_KEY` (secret): your Anthropic API key, used only to read the image.
  - `OCR_PASSCODE` (secret, recommended): a passcode the site asks for once, so strangers cannot use your key.

  Or from a terminal: `npx wrangler secret put ANTHROPIC_API_KEY`.

Either way you review and edit the rows before they are added. Portfolios are stored in your own browser only.

The **Tax** tool is in **More → Tax**. Import dated tradebooks (select multiple files together) to build a FIFO capital-gains ledger, or add a Zerodha Tax P&L workbook for broker-reported totals. The ledger can estimate tax for eligible listed-equity delivery trades and show an incremental estimate beside sell recommendations. Use **Corporate actions** to load provider-detected split ratios, classify them as splits or bonus issues, correct their dates/factors, then rebuild holdings from complete dated tradebooks. Unclassified events are not applied. Manual current-holdings imports are never silently quantity-adjusted. Unmatched transfers and missing history are flagged. This is not a filing-ready return and excludes other income, deductions, carry-forward losses, rights/merger events, surcharge or brokerage. Reconcile with your broker's annual tax report and a tax professional. Use **More → Find a page** to locate any portal section; the options panel scrolls on small screens.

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
