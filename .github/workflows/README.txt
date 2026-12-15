All GitHub workflow files for DalalLens (v129)

Copy the .github/workflows folder over your repo's .github/workflows folder.
Files with the same names are replaced. Nine files:

  backfill-details.yml     one-off company details load
  bhav-universe.yml        NEW. Stage 2: NSE bhavcopy, universe including delisted stocks (manual)
  gate-study.yml           manual backtest of the history check
  history-fetch.yml        NEW. Stage 1: batch fetch of every listed stock (manual, repeat)
  live-check.yml           manual live check of the site
  portfolio-backtest.yml   NEW. manual backtest of the buy and exit rules on the saved history
  tests.yml                runs the offline tests on every push
  update-data.yml          daily data update, 11:30 UTC on weekdays
  watchdog.yml             restarts the daily update if it has been missed

After uploading: commit and push, then check the Actions tab lists all nine.
