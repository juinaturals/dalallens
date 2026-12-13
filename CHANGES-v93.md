# v93: Batch A complete

A2 (date on every figure):
- Freshness card: a date and age for NSE prices, fundamentals, Nifty, gold and macro, monthly stock history, and the daily log.
- Date badges on the side panel price and fundamentals, the Gold plan prices, alerts, progress, goal, scorecard, macro and Today card.
- Worker: /api/macro now returns dates with each close.
- Limit: the Overview hero, the holdings list and the planner are drawn by the older engine code. They keep the single price-source line and do not have their own date badge yet.

A1 (real checks, to run on your computer):
- test/live_check.mjs (npm run test:live): checks each live data endpoint and the shape the portal expects.
- test/browser_smoke.mjs: now also checks the gold factors card and at least five date badges.
- Neither has been run by the author. The live check's expected shapes come from the code, so the first run may show mismatches.
