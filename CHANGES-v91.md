# v91: Gold as a long-term holding (add on dips)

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
