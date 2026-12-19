# DalalLens: operating routine

Times are IST (UTC + 5:30). Market hours are Mon-Fri 09:15-15:30.

## Automatic (no action needed)
| When (IST) | What runs | Where |
|---|---|---|
| Mon-Fri every 5 min, 08:30-16:25 | Price check, fires server alerts to Telegram | Cloudflare Worker cron |
| Mon-Fri 15:37 | End-of-day Telegram summary | Cloudflare Worker cron |
| Mon-Fri 17:00 | Daily market data update (update-data.yml) | GitHub Actions |
| Mon-Fri 19:30 | Watchdog: restarts the daily update if it was missed | GitHub Actions |
| Sat 09:00 | Call tracker: scores past calls | GitHub Actions (call-tracker.yml) |

## Daily (about 5 minutes, after 19:30 IST)
1. Actions tab: confirm "Update market data" and today's watchdog ran green. If red, open the log and re-run from the Actions tab.
2. Open the portal and check the Alerts tab top card: Server alerts on, Telegram set, last check time is recent.
3. Read the Telegram end-of-day summary and review any fired alerts.
4. If you hold stocks, check the Portfolio tab for stale prices (the portal shows a warning if data is old).

## Weekly (Saturday, about 15 minutes)
1. Check the Call tracker result from Saturday 09:00.
2. Run "Tests" manually once (Actions tab) to confirm the code still passes.
3. Check the Cloudflare Worker logs for errors (Worker > Logs).

## Quarterly (after each results season: roughly Jan, Apr, Jul, Oct)
1. Results data: import the new results CSV per stock in the portal, or let the daily update pick it up. Check a few recent quarters show correctly.
2. Run "Gate study" (manual). Read the result BEFORE changing any buy or history rule.
3. Run "Portfolio rules backtest" (manual) and compare against the previous quarter.
4. Run "History fetch" (manual, repeat until it reports every listed stock done) if new listings appeared.
5. Run "Bhavcopy universe" (manual) to pick up new and delisted stocks.
6. Run "Backfill company details" (manual) only if sector or company data looks wrong.
7. Review your holdings' thesis notes in My Analysis.

## When something changes
- New Telegram token or chat: update TG_TOKEN / TG_CHAT in Cloudflare Settings > Variables and Secrets, then redeploy.
- Changed ADMIN_PASSCODE: test with the Send Telegram test button in the Alerts tab.
- After any code upload: commit and push the FULL project folder, then check the Actions tab lists every workflow. Then run "Tests".
- Every upload that changes worker.js or wrangler.jsonc needs a Cloudflare redeploy.

## Quick health check
Open /api/health on the site. It shows alerts, Telegram, owner tools and the last check time.

Educational use only. Not investment advice.
