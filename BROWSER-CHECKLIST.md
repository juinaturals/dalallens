# Browser checklist for My Analysis (run before trusting any number)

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
