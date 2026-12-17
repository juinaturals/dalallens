# DalalLens update: all files, in repo folder layout

Copy each file to the same path in your repo (replace if it exists).

## Root
- .gitignore                (new or replace)
- package.json              (replace)

## public/  (website)
- index.html                (replace: stock chart and Charts tab use 10-year history)
- chart-pro.js              (new: one chart engine)
- history-load.js           (new: loads the packed 10-year history)
- history-codec.js          (new: reads the packed history files)

## scripts/
- build.mjs                 (replace: also copies packed/prices into the site)
- pack_history.py           (new or replace: packs and restores history)

## test/
- test_chart_pro.mjs        (new)
- test_mx2.mjs              (replace)
- test_history_codec.mjs    (new)
- test_history_load.mjs     (new)

## .github/workflows/
- history-fetch.yml         (replace)
- history-pack.yml          (new)
- portfolio-backtest.yml    (replace)
- bhav-universe.yml         (replace)

## Delete
See DELETE-THESE-FILES.txt (public/mx2.js and .github/workflows/history-shard.yml).

## After copying
1. Actions → History pack → Run workflow (one time).
2. Actions → Portfolio rules backtest → Run workflow (check the log for "restored 5970 files").
3. Open a stock page on the site and check the chart goes back about 10 years.
