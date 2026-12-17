# Portal chart upgrade and search fix

## Upload these (same paths in your repo, replace or add)
- public/chart.html      (replace: GoCharting-style chart page)
- public/index.html      (replace: search now opens the stock's chart; fixes the Charts tab)
- test/test_detect.mjs   (new)
- package.json           (replace: runs the new test)

Upload nothing else. The other files from your current portal stay as they are.

## What changed
Search box: typing a stock now sets it on the Charts tab and opens its chart. Before, it opened an old summary popup and the Charts tab kept the previous stock.

Chart page (chart.html):
- Header with symbol, company name, last price and day change (green or red).
- Timeframe buttons (1m, 5m, 15m, 1H, D, W, M).
- Left drawing toolbar: Cursor, Level, Trend line, Fibonacci, Clear. Esc cancels a drawing.
- Indicators menu with checkboxes instead of a long dropdown.
- Fit, Log scale, Layout (1, 2 or 4 charts), Maximize, browser Full screen and Save picture buttons.
- Drawings are saved per stock and shown on every timeframe (before, they were per timeframe).
- Pattern detection now works on this page. It was missing the double top, double bottom and head-and-shoulders patterns, because patterns.js was not loaded.
- Crosshair legend uses fast lookup, so it stays smooth on long histories.

## Check on your phone after upload
1. Search for a stock on the home page. Its chart should open on the Charts tab.
2. Tap the full-screen option on that chart. The chart page should open with the stock name and price in the header.
3. Tap Level, then tap a price on the chart. A gold line should appear. Reload the page. It should still be there.
4. Turn on Indicators, then Pattern. Pattern names should appear under the chart.
5. Tap Log, Fit and Save picture. Each should work.

## Not tested in a real browser
The page is checked for syntax and logic, but I could not click through it here. If a button does nothing, tell me which one.
