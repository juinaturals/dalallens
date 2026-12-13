# v86: My Analysis batches 1 to 6 (complete)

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
