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
| Quarterly | `public/dq/<first letter>/SYMBOL.bin` (one gzip JSON per stock) | up to 12 quarters with YoY and QoQ, 5 years of income statement, balance sheet and cash flow, ratios, every dividend and split, holders, profile | only when the company reports (see below) |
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

## My Analysis: what it does

- **Sections:** Overview, Actions, Risk, Charts and AI. Overview holds alerts, Today, goal, progress, data freshness, call scorecard and call journal.
- **Side panel:** tap a holding for its chart, reason, XIRR, valuation, thesis, notes and, for a sale, estimated charges and a switch check.
- **Alerts:** an exit level is a warning, never an automatic sale. Results due within a week also raise an alert.
- **Call scorecard:** one record for My Analysis, Ideas and Reversals calls, checked at 3, 6 and 12 months against Nifty.
- **Gold:** long-term gold is held by policy, not by the stock exit rules. The Gold plan sizes dip buys from your whole portfolio: the gap to a target gold share, split across dip levels (5, 10 and 15% below the 52-week high). Nothing is bought automatically.
- **Date on every figure:** prices show their source and age; fundamentals, Nifty, macro and history show their dates.
- **Data stays in each browser:** journal, goals, notes, thesis and gold buys are stored locally, so a phone and a laptop keep separate copies.

## Testing

On your own computer (needs Node.js 18 or later):

    npm install
    npx playwright install chromium
    npm run test:batch-a -- https://dalallens.juinaturals.com

This runs the unit and tax tests, the live data check and the browser test, and writes `smoke-output/batch-a-report.txt` plus screenshots. Run `npm test` for the unit and tax tests only (no internet needed).

Other commands: `npm run test:live -- <site>` (data endpoints only) and `npm run test:browser -- <site>` (browser only).

Note: the live check's expected data shapes were written from the code, not a live response, so a mismatch may mean the check needs updating.

## iPhone checks (manual, Safari)

1. Open My Analysis and check the five section buttons.
2. Scroll Overview: Alerts, Today, Goal, Progress, Data freshness, Call scorecard and Call journal should each show date badges.
3. Switch between sections; only the chosen one should show.
4. Tap a holding: the side panel rises from the bottom, showing XIRR, thesis and notes. Type a note, close, reopen; the note should still be there.
5. Open a chart, pinch to zoom and swipe sideways; the page should not move.
6. In Goal, enter a target, date and monthly amount, then Save; the summary should update.
7. In Gold plan, change the target share and save; the summary should update.
8. Tap Export journal; Safari should offer a JSON download.
9. Stay on My Analysis for three minutes, scrolled down: no flashing, and the scroll position stays.
10. In AI, enter a wrong passcode: "Wrong passcode" should appear and you should be asked again.
11. Turn the phone sideways and back: tables and charts should stay readable.
12. Turn on airplane mode and reload: you should see a message, not a blank screen.
13. From the Home Screen icon, tap Turn on alerts on this device and allow notifications (iOS 16.4 or later).

For console errors, use Safari's Web Inspector from a Mac (iPhone: Settings, Safari, Advanced, Web Inspector; Mac: Develop menu, your iPhone, the site).

## Decisions

- **Exit levels are warnings only.** A breached exit level raises a warning and never sells by itself. The trend-based EXIT rule is separate.
- **One scorecard** covers My Analysis and Ideas and Reversals calls.
- **Gold** is sized from the whole portfolio, with a default target of 10% (adjustable from 0 to 30%).
- **Two or more macro headwinds** halve each gold dip buy (can be turned off).

## AI setup

- `AI_PROVIDER` = `gemini` (in wrangler.jsonc).
- Secret `GEMINI_API_KEY` must be set.
- Optional variable `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). If Google retires a model again, set this in Cloudflare Settings, Variables, and redeploy.
- Secret `AI_PASSCODE` (or `OCR_PASSCODE`) locks the AI box.

## Troubleshooting

- **Browser test: "Executable doesn't exist" or Playwright error.** Run `npx playwright install --with-deps chromium`. The `--with-deps` option installs the system libraries Chromium needs, which Cloud Shell and some Linux systems also require.
- **Live check: NSE prices fail outside market hours.** The check prints the raw response. Send it with the report.

## Known check result: NSE price coverage

`/api/nse/ltp` returns only the symbols NSE gives a positive price for. It now also returns `missing` (requested symbols not priced) and `rows` (how many rows NSE sent). The live check prints both. A missing symbol may be an NSE data gap or a feed problem, so check the `missing` list before deciding it's a bug.

## NSE price coverage (fixed in v100)

NSE's bulk equity list returns about 500 rows, so some holdings (for example TCS, RELIANCE, HDFCBANK and ICICIBANK) were missing from it. `/api/nse/ltp` now fills those gaps one symbol at a time, using the same lookup as `/api/nse/equity/`. It fills up to 25 gaps per request and reports `filled` (gaps closed) and `missing` (still unpriced). If a holding is still missing, check `missing` in the response.

## Browser test: test portfolio

The browser test loads a three-stock test portfolio (TCS, INFY, GOLDIETF) into its own browser profile, because My Analysis only draws its cards when holdings exist. Your real holdings are not touched.

## Change log

- **v83:** base for the My Analysis work.
- **v86:** sections, Today summary, call journal, side panel, XIRR, charges, alerts, progress, goals and call scorecard.
- **v87:** data freshness card and price sources.
- **v89:** flicker fix and scroll position kept.
- **v90:** wrangler configuration as specified; separate "Passcode required" and "Wrong passcode" messages.
- **v91:** long-term gold plan and gold factors (dollar, yields, oil, rupee, gold trend).
- **v92:** warning-only exit levels; one scorecard; gold sized from the whole portfolio.
- **v93:** date badges on the cards; live data check; extended browser test.
- **v94:** date badges on the headline, holdings and planner.
- **v95:** one-command test run and Batch A guide.
- **v101:** browser test seeds a test portfolio into its own profile so the My Analysis cards can be checked.
- **v100:** NSE price endpoint fills symbols missing from the 500-row bulk list, one at a time (up to 25 per request).
- **v99:** the NSE price endpoint reports which requested symbols it could not price, and how many rows NSE returned.
- **v98:** the live check prints the raw NSE response when it fails; clearer browser-install message.
- **v97:** Gemini model default changed to gemini-3.5-flash-lite (GEMINI_MODEL overrides).
- **v96:** consolidated: app code in public/myx.js, tests in test/run.mjs, notes in this README.

## Earlier change notes (merged from the root)

### CHANGES-v84.md

v84: My Analysis batches 1 to 3

Changed files: public/myx.js (one hook line), public/index.html (one script tag), public/mx2.js (new).

Batch 1: My Analysis is split into Overview, Actions, Risk, Charts and AI. Overview has a Today card (up to three actions, plus what changed since your last visit), a call journal (logged when an action changes, exportable as JSON) and daily history on this device.
Batch 2: tapping a holding opens a side panel (desktop) or bottom sheet (phone) with chart, reason, holding figures, valuation, thesis and notes. Charts pinch-zoom and scroll sideways on phones.
Batch 3: XIRR per holding, thesis and review date, estimated charges before a sale (rates in RATES at the top of mx2.js), and a switch hurdle.

Not included yet: alerts and progress (batch 4), goals (batch 5), call scorecard (batch 6). Cash-flow valuation: no such module was found in v83, so none is shown.
Test: node test of XIRR, journal, changes and charges (passes). Not yet run in a browser or against live NSE data.
Data is stored in each browser's localStorage, so phone and laptop keep separate journals.

### CHANGES-v86.md

v86: My Analysis batches 1 to 6 (complete)

Changed since v84: public/mx2.js (full rewrite, all six batches). public/myx.js and index.html as in v84.

1. Sections: Overview, Actions, Risk, Charts, AI.
2. Today card and what changed since your last visit. Call journal (exportable) and daily history.
3. Side panel per holding: chart, reason, holding figures, XIRR, valuation, thesis, notes; bottom sheet on phones; pinch zoom on charts.
4. Charges and switch hurdle before a sale (rates at the top of mx2.js).
5. Alerts: exit level broken, within 3% of it, results due within 7 days. Progress: portfolio and health score against Nifty.
6. Goal: target, date, monthly amount, assumed return. The monthly amount becomes the planner's new money; short horizon prompts Cautious mode.
7. Call scorecard: buy and top-up calls checked against Nifty at 3, 6, 12 months; exit and trim calls right if the stock lags. Shown as "too early" below 20 checked calls.

Test: node test/test_mx2.mjs (unit checks). Not yet run in a browser or against live data.
Data is stored in each browser's localStorage.

### CHANGES-v87.md

v87: Batch A (trust)

Changed since v86: public/mx2.js (freshness helpers, freshness card, price source in the side panel),
test/test_mx2.mjs (freshness and contract checks), BROWSER-CHECKLIST.md (manual browser steps).

Not done in this environment: no browser is installed here and there is no internet access,
so the screens and live NSE responses have not been tested. Run BROWSER-CHECKLIST.md.

### CHANGES-v89.md

v89: flicker fix and alert conflict

- public/mx2.js: My Analysis redraws merged into one per frame; scroll position kept. Exit-breach alerts that
  conflict with a HOLD rule now say so in the text.
- public/myx.js: the minute price refresh redraws My Analysis only when prices changed.

Open decision (not changed here): what the portfolio rule should do when the price is below the exit level.

### CHANGES-v90.md

v90: wrangler.jsonc as specified; passcode messages fixed

- wrangler.jsonc: replaced with the version you specified (AI_PROVIDER gemini, dist assets, custom domain).
- worker.js: a missing passcode returns "Passcode required"; a wrong one returns "Wrong passcode".
  Typed value and secret are trimmed before comparing.
- public/myx.js: the AI box asks again after a wrong passcode (up to 3 tries) and shows a clear message.

Setup reminders (Cloudflare dashboard, not in code):
- Secret GEMINI_API_KEY must be set, or AI research returns "not switched on yet".
- The passcode secret is AI_PASSCODE if set, otherwise OCR_PASSCODE. Use the same value you type in the app.

### CHANGES-v91.md

v91: Gold as a long-term holding (add on dips)

- worker.js: /api/macro returns about 3 months of daily closes for the dollar index, US 10-year yield, Brent, gold and USD/INR (cached 1 hour).
- public/myx.js: gold holdings (names containing GOLD or SGB) are held by policy: the stock exit, reduce and top-up rules are not applied to them.
- public/mx2.js:
  - Gold plan (Actions): dip ladder below the 52-week high (default 5, 10, 15%), a rung re-arms only after a 5% recovery,
    suggested units, "Mark bought" to record a buy, average cost and logged dip buys. Nothing is bought automatically.
  - Gold factors (Risk): dollar, US yield, Brent, USD/INR and gold trend, each marked headwind, tailwind, mixed or neutral.
    Two or more headwinds halves the suggested dip buy (you can switch this off).
  - Exit-level alerts no longer apply to gold.
- Not included: RBI and Fed decision dates (not in the data feed), and any price forecast.

Tests: all unit checks pass, including the gold ladder and macro readings.

### CHANGES-v92.md

v92: decisions applied

1. Exit levels are warnings only. Alerts say "Warning: below exit level ... No automatic sale". The "Exit below" wording on the cards is now "Warning below". The trend-based EXIT rule (weekly and monthly trend breaks) is separate and still applies; Batch B will test it.
2. One call scorecard. My Analysis calls plus Ideas and Reversals calls (Add, Possible, Idea, Early as buys; Book, TRIM, EXIT as sells). The scorecard shows how many calls came from each source.
3. Gold is sized from the whole portfolio. Default target 10% of portfolio (adjustable, 0 to 30). Gap to target is split evenly across the dip rungs (5, 10, 15%), then shared among gold holdings. Two or more macro headwinds halve each rung.

Not done: the Ideas card on its own tab still shows its old track record. It can be hidden once you confirm this scorecard is the one you want.

### CHANGES-v93.md

v93: Batch A complete

A2 (date on every figure):
- Freshness card: a date and age for NSE prices, fundamentals, Nifty, gold and macro, monthly stock history, and the daily log.
- Date badges on the side panel price and fundamentals, the Gold plan prices, alerts, progress, goal, scorecard, macro and Today card.
- Worker: /api/macro now returns dates with each close.
- Limit: the Overview hero, the holdings list and the planner are drawn by the older engine code. They keep the single price-source line and do not have their own date badge yet.

A1 (real checks, to run on your computer):
- test/live_check.mjs (npm run test:live): checks each live data endpoint and the shape the portal expects.
- test/browser_smoke.mjs: now also checks the gold factors card and at least five date badges.
- Neither has been run by the author. The live check's expected shapes come from the code, so the first run may show mismatches.

### CHANGES-v94.md

v94: Batch A, code complete

A2 (date on every figure): now also covers the Overview headline price line, each holding row in Portfolio/My Analysis, and the planner. Figures from a non-NSE source show "date unknown" rather than a guessed date.

A1 status: the code to run the real checks is in place (test:live, test:browser). Neither has been run against the live site yet. Batch A is complete when both pass on your machine, or when you confirm the failures are only expected-shape mismatches that we then fix.

### CHANGES-v95.md

v95: Batch A, one-command test run for your computer

- scripts/batch_a.mjs and `npm run test:batch-a -- <site>`: runs the unit tests, tax tests, live data check and browser test, then writes smoke-output/batch-a-report.txt.
- BATCH-A-README.md: step-by-step setup and phone checks for a computer and an iPhone.
- App code is the same as v94.

Batch A is verified only when the report shows all groups passing on your computer.

### BATCH-A-README.md

Batch A: run the tests on your own computer

You need a computer with internet (Windows or Mac) and an iPhone for the phone checks.

## 1. Install Node.js (once)

Download the LTS version from nodejs.org and install it. Check it worked: open a terminal (Mac: Terminal; Windows: PowerShell) and type `node -v`. You should see a version number 18 or higher.

## 2. Set up the project (once)

1. Unzip `dalallens-v95.zip` into a folder, for example `Desktop/dalallens`.
2. In the terminal, go into that folder: `cd Desktop/dalallens`
3. Install the tools: `npm install`
4. Install the browser: `npx playwright install chromium`

## 3. Run Batch A (every time)

    npm run test:batch-a -- https://dalallens.juinaturals.com

This runs the unit tests, the tax tests, the live data check and the browser test. It takes a few minutes. At the end it prints PASS or FAIL for each group and writes `smoke-output/batch-a-report.txt`.

## 4. Phone check (iPhone, manual)

Work through the steps in `BROWSER-CHECKLIST.md` in Safari on the iPhone. Note any step that fails, the iOS version, and a screenshot.

## 5. What to send back

- `smoke-output/batch-a-report.txt`
- The `smoke-output` folder (screenshots)
- The phone step numbers that failed, with screenshots

## Notes

- The browser test uses your saved holdings. Run it in a browser where your portfolio is loaded.
- A live check failure can mean the expected data shape was guessed wrong, not that the site is broken. Send the report anyway.

### BROWSER-CHECKLIST.md

Browser checklist for My Analysis (run before trusting any number)

Run on a laptop browser and on a phone. Open the site, go to My Analysis, and tick each item.

1. Overview shows: alerts, Today, Goal, Progress, Data freshness, Call scorecard, Call journal.
2. Section buttons (Overview, Actions, Risk, Charts, AI) each show only their cards.
3. Data freshness lists the price source for every holding and the fundamentals date.
4. The fundamentals date matches the one in the page footer ("Fundamentals updated ...").
5. Tap a holding: the side panel opens on the right (desktop) or from the bottom (phone), without the row expanding.
6. In the panel, the price line shows the same source label as the freshness card.
7. The chart in the panel pinch-zooms on a phone and scrolls sideways when it is wider than the screen.
8. Thesis, review date and notes are still there after reloading the page.
9. Goal: save a target, date and monthly amount; the planner's new money changes to the monthly amount.
10. Alerts: set one holding's exit level above its price on purpose; the "Below exit level" alert appears.
11. Export journal downloads a JSON file with the logged calls.
12. Browser console has no red errors while you do the above (open developer tools, Console tab).

Record any failure with: the step number, the device, and a screenshot.

## Automated version

On your own computer, with internet access:

    npm i -D playwright && npx playwright install chromium
    npm run test:browser -- https://dalallens.juinaturals.com

It opens My Analysis at desktop and phone sizes, runs the main checks, and saves screenshots and a report in smoke-output/. Send that folder if anything fails. The script itself has not been run yet, so its first run is also a test of the script.

## Live data check

    npm run test:live -- https://dalallens.juinaturals.com

Checks each data endpoint the portal uses (prices, Nifty, macro, stock history, global markets, data files) and prints a PASS or FAIL for each. The expected shapes were written from the code, not from a live response, so the first run may show shape mismatches. Send the output if anything fails.

## v101
- `public/calls.js`: one holding call (top up, trim, exit, add new, hold) used across portfolio screens and stock pages; older competing cards are hidden.

## v100
- `public/batchc.js`: rebalancing cost and FIFO sale check (My Analysis → Actions), data-date line, phone overflow fix.
- Stock page valuation now shows growth × required return.
- Not verified here: live NSE/API data, stock pages with price history, the portfolio backtest on real prices (run the "update-data" workflow).

## v102
- `public/batchd.js` (Batch C): **cash-flow valuation range** in My Analysis → Risk (low, base and high value per share from each company's saved free cash flow, with growth and discount rate you can change). **Sell planner** in My Analysis → Actions: first-in-first-out against the tax-aware choice of lots, using your open lots and tax settings. The planner never does worse than first-in-first-out.
- Fixed: the trade ledger crashed if `dl_trades` was not a list; it now treats bad saved data as empty, as holdings already do.
- Tests: `node test/test_batchd.mjs` (valuation, tax rules, 300 random portfolios). Also part of `npm test`.
- Checked in a browser against the saved company files: valuation for ITC, RELIANCE and TCS, and the planner with dated lots.
- Not verified here: live NSE and Yahoo data, phone layout of the new cards, and the valuation against a broker or analyst model. Growth from history is noisy: RELIANCE's history implies 242% a year, so the card caps it at 25%.

## v103
- **Phone check page:** open `https://<your-site>/check.html` on the iPhone (Safari). Tap **Run checks** (about 2 minutes), then **Share report** and send the file. It checks the live data endpoints, opens My Analysis at phone width and checks every section for sideways scrolling, checks the cards, and checks that each holding's action agrees across the Today rules and the research table. It also lists any errors.
- **One limit rule:** research position size and the risk text now check each holding against its own tier limit from the Today rules. The single "Max % per stock" setting is no longer used as the limit on those cards.
- **Valuation:** growth is the median of year-to-year changes. If the yearly cash flow changes sign, or moves more than 100% in a year, the card uses an 8% assumption and says the history is too erratic. A column shows the analysts' average target, to compare against.
- **Repository size (measured):** public/dq is 3.2 MB across 796 files. A full rewrite every week would add about 170 MB a year, so there is no urgent problem. Revisit when the repo reaches about 500 MB, and then move the per-stock files to Cloudflare R2.
- Tests: `npm test` now includes the valuation tests (robust growth and the planner).

## v104 (permanent fixes from the first phone report)
- **Phone check, section buttons:** matched by the first word of the label, so counts such as "Actions 7" are found. If a section is missing, the report lists the labels found on the page.
- **Phone check, no false passes:** the consistency check now passes only when it has compared at least one holding in the research table. If the research card is missing, it warns instead.
- **Deployment:** the phone report from the live site showed the Valuation, Sell planner, Portfolio research and AI cards as missing. Confirm the deployed site serves the current files: `https://<site>/batchd.js` and `https://<site>/check.html` should both load. If not, redeploy v104.

## v105: proof check before any buy
- **Every stock page** has a Proof check card: why this call (10 chart checks, price levels that would change the trend, what changed since your last visit), similar past days (1, 3, 6 and 12 months later, against Nifty and against any day), past calls of the trend rule on that stock against just holding, and seasons (month by year, and the 3 months after today's date).
- **Gate:** Top up and Add new are held back when history or the chart does not support them, and cut to one part when the evidence is mixed or thin. It lives in `myx.js` (`build` and `planner`), so all holding screens agree. Trim and Exit are never blocked.
- **Portfolio and My Analysis** list every holding's result, weakest first. **Ideas** cards carry a badge (they are labelled, not removed).
- Block when: in similar periods the typical 3-month move was zero or less, or it rose less than 45% of the time, or 10 points less often than any day; or fewer than half the chart checks pass. Pass needs at least 8 similar periods. These thresholds are judgement calls and have not been back-tested.
- New endpoint `/api/series/SYMBOL` (10 years, adjusted). New files `public/proof-core.js`, `public/proof.js`. Tests: `node test/test_proof.mjs` (part of `npm test`).
- Also fixed: the Live from NSE card crashed when NSE returned no quote; Company details overflowed sideways on a phone.
- Checked in a browser with made-up price data at phone width, not with live Yahoo or NSE data. Open `/check.html` after deploying.


## v105: daily update reliability
- **Rate limits pause, they don't stop:** when Yahoo rate-limits, the details step waits a short cooldown and carries on. Stocks not reached stay queued for the next run. Before this, the step ended after 12 rate limits, which is why a run could finish with only a few hundred stocks done.
- **Shorter retries:** a rate-limited stock no longer waits about 100 seconds per attempt. The shared pause does the waiting.
- **Watchdog:** `.github/workflows/watchdog.yml` runs at 14:00 UTC on weekdays. If the last "data update" commit is more than 20 hours old, it starts the daily update. Nothing runs if today's update already happened.
- **Harmless warnings in the log:** the three delisted symbols (MILEGEARS, MEHTAHITEC, TANFACIND) and the BSE 403 do not stop the NSE data from updating.
- Test: `test/test_rate_limit_pause.py` (run in a scratch copy, see the file's note).

## v106: trim rule and missing prices
- **One trim rule everywhere:** a holding is trimmed or reduced only when it is above your ceiling (default 10%, the setting "Max % per stock" or `dl_ceil`), and it is trimmed back to one point below. The same rule applies in My Analysis, the Plan, the legacy My Analysis view and the scorecard.
- **Signals are Watch, not Trim:** a weekly topping setup, an overheated RSI, a weak company score or a deep loss below the 200-day average now sets a stop and a reason, with no sale, unless the holding is above the ceiling.
- **Exit stays for broken cases:** a results warning with both long-term trends down is still an Exit.
- **Holdings no longer vanish:** a holding whose saved price is empty used to drop out of My Analysis and the Plan. The price now comes from the live quote, then the saved price, then the analysed price.
- **Test:** `python3 test/test_trim_rule.py http://localhost:PORT` runs against a running server. It fails if anything under the ceiling is trimmed or sold, or if an oversized holding is not trimmed.
- Not verified here: live prices, and how the trims look on an iPhone.

## Backtest guards

The portfolio backtest now holds up to 20 stocks, buys only liquid stocks (median Rs 5 crore a day, price Rs 20 or more), stops new buys while the Nifty is below its 200-day average, and sells after a 25% fall from the highest close. These apply to the backtest only, not yet to the live Buy and Sell advice. They were chosen after seeing the same history, and delisted stocks are missing, so the figures are optimistic.

Results depend heavily on luck of timing: starting the weekly decisions two trading days later changed the yearly return from 20.2% to 14.19% (checked 16 Dec 2026).

## Live buy guards and ranking (16 Dec 2026)

`public/guards.js` blocks live Top up and new-money buys when the Nifty is below its 200-day average, the price is under Rs 20, or average traded value is under Rs 5 crore (20-day average live, 60-day median in the backtest). The 25% stop and the steadiest-first ranking are in the backtest only.

Backtest, five weekly starting days: yearly return 18.4% to 27.9%, middle 22.5% (old ranking: 14.2% to 23.3%, middle 20.2%). Still missing: delisted stocks, because history/bhav holds closing prices only.

## Steadiest ranking, fall warnings and delisted stocks (16 Dec 2026)

- Live new-money ideas are ordered steadiest first once the daily update has written the new `sm` column. They still need a company score of 60 or more, which the backtest does not use.
- The portfolio calls card warns when a holding is 25% or more below its highest close since the oldest share still held was bought. It needs an imported tradebook. It is a warning, not a sell order.
- Delisted stocks enter the backtest only after **Actions > bhav-universe** has been run again (it now saves open, high, low and volume), followed by the portfolio backtest. Expect the return to change.
