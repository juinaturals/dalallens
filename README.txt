Gate study update (v112)

Upload these two files into your repo, keeping the folders:
  scripts/gate_study.mjs     now writes a with-stale comparison next to the main result
  test/test_gate_study.mjs   tests for the change

No workflow change. Then commit, push, and run "Gate study" once from the Actions tab.
The new public/gate-study.json has a "withStale" section with its own verdict, verdicts and halves.
