Fix for the failed "Portfolio rules backtest" run

Error: SyntaxError: The requested module './fetch_history.mjs' does not provide an export named 'existingFileFor'

Cause: portfolio-backtest.mjs (the new version) imports existingFileFor from fetch_history.mjs.
The fetch_history.mjs in your repo is the older version, from before the history folders were sharded.

Replace these files in your repo, keeping the folders:
  scripts/fetch_history.mjs          REQUIRED. This is the file that fixes the error.
  scripts/portfolio-backtest.mjs     (already updated by you)
  test/test_portfolio_backtest.mjs   (already updated by you)
Also included, from the sharding change, so the set is complete:
  scripts/bhav_universe.py, scripts/shard_history.py
  test/test_history_stage.mjs, test/test_bhav_parse.py, test/test_shard_history.py
  .github/workflows/tests.yml, history-shard.yml, portfolio-backtest.yml
  package.json

Then commit, push, check that the Tests workflow is green, and run Portfolio rules backtest again.
