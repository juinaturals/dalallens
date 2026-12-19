# Alerts v2: reliable Telegram alerts, test tools, end-of-day summary

## Upload to your repo (same paths; replace)
worker.js, wrangler.jsonc, package.json, README.md, src/alerts.mjs, public/alerts-core.mjs, public/alertcentre.js, public/chart.html,
test/test_alerts_v2.mjs (new), test/test_alert_panel.mjs (new)

## One-time setup in Cloudflare (Worker > Settings > Variables and Secrets)
- TG_TOKEN and TG_CHAT: already added.
- ADMIN_PASSCODE (new secret): any password you choose. It switches on the two test buttons. Without it they stay off.
- The KV binding must be named ALERTS (wrangler.jsonc now says so; the old name DALALLENS_ALERTS also still works).

## How to test (works on a closed market)
1. Open the portal, go to the Alerts tab. The top card shows: Server alerts on, Telegram set, Owner tools on, and when the last check ran.
2. Tap Send Telegram test. Enter the ADMIN_PASSCODE. A message should arrive in Telegram. If not, the card names the failing step (token, chat, or missing secrets) and the fix.
3. Tap Test my alerts now. It pretends every alert was on the other side of its level, checks real prices, and sends clearly marked TEST messages for alerts whose level has been reached. It changes nothing.
4. On a trading day, set an alert just past the live price. The 5-minute check sends one Telegram message when the price crosses it.

## What changed
- A new alert records the live price straight away and tells you if it is already past the level (it only fires on a crossing).
- Alerts you add or delete while a check is running are no longer lost.
- The check writes to storage only when needed (far fewer KV writes), and fetches NSE prices once per run.
- Fired alerts older than 7 days are removed, and only active alerts count toward the 50 limit.
- Telegram errors are logged and shown (never with the token). Messages include a chart link.
- The Alerts tab lists your server alerts and lets you delete them. /api/health shows alerts, Telegram, owner tools and the last check.
- Weekday summary at 15:37 IST: alerts nearest to firing, and what fired today. Quiet if there is nothing to report.
- Worker logs are switched on (Worker > Logs).

## Still true
- The server notifies one Telegram chat. Prices are NSE/Yahoo, up to a few minutes delayed. Educational only, not investment advice.

---
# Batch C (full): server alerts, Nifty compare, faster long history, mobile sheets

## Upload to your repo (same paths; replace, or add if new)
- worker.js                       replace
- wrangler.jsonc                  replace (adds the 5-minute market check)
- src/alerts.mjs                  new
- package.json                    replace
- public/chart.html               replace
- public/chart-logic.js           new
- public/patterns.js              replace
- public/index.html               replace
- test/test_alerts_server.mjs     new
- test/test_worker_alerts.mjs     new
- test/test_chart_logic.mjs       new
- test/test_detect.mjs            new
Delete: public/detect.js (see DELETE-THESE-FILES.txt)

## One-time setup on Cloudflare (needed for server alerts only)
1. Create a KV namespace named DalalLens-alerts (Workers & Pages → KV → Create).
2. In your Worker: Settings → Bindings → Add → KV namespace. Variable name: ALERTS. Pick the namespace above.
3. For Telegram notifications (optional): add two secrets in Settings → Variables and Secrets:
   - TG_TOKEN: the bot token from @BotFather
   - TG_CHAT: your chat id
4. Deploy. Without step 2, everything still works; alerts just stay in the browser.

Important: the server notifies one Telegram chat only. It is built for a personal portal. For notifications to many different people, each user needs their own channel, which is a separate later step.

## What is new
- **Server alerts:** alerts set on the chart page are also saved on the server. A check runs every 5 minutes on weekdays from 08:30 to 16:30 IST. A fired alert sends a Telegram message (if set up) and is marked fired, so it does not repeat. Each browser can keep up to 50 alerts.
- **vs Nifty:** the "vs Nifty" button shows relative strength: the stock against Nifty, starting at 100. Above 100 means it is beating Nifty.
- **Faster long history:** daily charts load the packed 10-year file from the site, plus one year of recent bars from the server, instead of 10 years from Yahoo each time.
- **Mobile sheets:** on phones, Indicators and Templates open as a sheet from the bottom.

## Check on your phone
1. Open a chart, click Alert, type a, then a price. Look for "Alert also saved on the server" (or the note that server alerts are not on yet).
2. Tap vs Nifty. The line should start at 100.
3. On a phone, tap Indicators. The menu should slide up from the bottom.
4. Open a stock with a 10-year history. The daily chart should load quickly.

## Known limits
- Recent bars come live from Yahoo and older bars come from the packed file. If a stock had a split or bonus in the last year, a small step can appear at the join. Check one such stock. If you see a step, tell me the stock name.
- The 5-minute check uses Yahoo's delayed price, not a live feed.
- Not tested in a live Cloudflare or Telegram setup. The Worker's alert endpoint and check are tested with a fake store and no network.
- Not done: the one chart engine (stock sheet still has its own chart), and the scanner ranked by history.
