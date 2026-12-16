# DalalLens: full update (merge + unified charting)

## Copy into your repo (same paths)
- public/index.html          merged: duplicate rsiS/macdS removed; Charts tab and stock sheet now use DLChart; old SVG chart removed; chart-pro.js script tag added
- public/chart-pro.js        NEW: one chart engine (LightweightCharts) with D/W/M, candles, volume, SMA 20/50/200, EMA 21, Bollinger, RSI and MACD panes, crosshair legend, buy/stop/target and pivot/support lines, swing markers
- test/test_chart_pro.mjs    NEW: offline tests for the chart engine
- test/test_mx2.mjs          now tests My Analysis inside public/myx.js
- package.json               adds test_chart_pro to "npm test"

## Delete from your repo
- public/mx2.js              duplicate of My Analysis code already in myx.js (all 44 functions identical; not loaded)

## What the stock chart shows now
Charts tab: Daily/Weekly/Monthly, SMA 50 and 200, volume, support/resistance/stop lines. Toggles: SMA 20, SMA 50, SMA 200, EMA 21, Bollinger, Volume, RSI, MACD.
Stock sheet "Full chart": keeps its existing Pivots / Buy-stop-target / Averages / Support-resistance toggles, now drawn by the same engine, plus swing markers.

## Checks run (offline, all pass)
scripts/test-tax.mjs, test/run.mjs, test_batchd, test_proof, test_gate_study, test_status, test_portfolio_backtest, test_call_tracker, test_shared_call, test_history_stage, test_mx2, test_chart_pro. Every public/*.js and every inline script in index.html passes a syntax check.

## Not verified (needs a browser)
- How the chart looks on a phone and in dark mode.
- That LightweightCharts 4.2.0 accepts every option used (the portal already loads this version, so it is likely fine).
- The My Analysis side panel (myx.js charts(k)) still uses its own SVG chart. Converting it needs a small hook after its HTML is inserted, and I did not change it without a browser to test. It is the last duplicate renderer.

## Known leftover
- legacy priceChart/volChart/rsiChart/macdChart in index.html are still the fallback when the chart library fails to load.
- sma in proof-core.js duplicates engine.js on purpose (tests import proof-core.js on its own).
