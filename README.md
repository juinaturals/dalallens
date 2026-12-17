# Charting: batches 1, 2 and 3

## Replace or add (same paths in your repo)
- public/index.html        (replace: stock chart has pattern panel, drawing tools, and uses the new hooks)
- public/chart-pro.js      (replace: adds the drawing and pattern hooks)
- public/chart-tools.js    (new: batch 1, drawings)
- public/patterns.js       (new: batches 2 and 3, pattern detection and backtest)
- test/test_patterns.mjs   (new)
- test/test_chart_tools.mjs (new)
- package.json             (replace: runs the new tests)

## What you get on a stock page
1. **Drawings (batch 1).** Under the chart: Select, Trend, Level, Box, Fib, Note, Undo, Clear. Tap Trend, tap two points on the chart. Drawings are saved in this browser for each stock.
2. **Patterns (batch 2).** Double top, double bottom, head and shoulders, and inverse head and shoulders. The engine checks daily, weekly and monthly charts. The latest one shows its neckline, target and stop on the chart.
3. **Backtest (batch 3).** The panel below the chart shows how often each pattern reached its target before its stop, over this stock's history. It is a record of past results, not a forecast.

## Check on your phone
1. Open a stock, tap the full chart, and tap **Trend**. Tap two points. A blue line should appear and stay after you reload.
2. Tap **Clear** to remove the test drawing.
3. Look for the **Pattern** panel below the chart. It shows the latest pattern (or that none is forming) and the past record for that stock.
4. Switch to Weekly and Monthly. The pattern panel should update.

## Limits
- The drawing tools and pattern lines are drawn over the chart. They have not been tested in a real browser yet, so please report anything that looks wrong.
- Patterns are found with simple rules, so they will sometimes miss a pattern a person would see, or mark one that isn't there. The backtest shows how well each rule worked on this stock.
- Drawings are saved in this browser only. Clearing site data removes them.
