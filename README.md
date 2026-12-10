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

## Local test

```sh
npm run build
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
