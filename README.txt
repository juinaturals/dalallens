DalalLens v125: the live check now gets through to the app, and two real findings are fixed

The last live report (juinaturals.com) showed:
  phone_check_page   PASSED: the app loaded on the live site. The bypass and the virtual display work.
  trim_rule          FAILED: a holding at 84.5% of the portfolio was not trimmed.
  action_consistency FAILED: a mismatch that came from the test, not the app.

Changes:
1. public/myx.js (a behaviour change, please read):
   A stock with an open results warning used to get REVIEW even when it was far above the per-stock ceiling.
   Now, unless its weekly trend has broken (EXIT still applies first), an oversized holding gets REDUCE: trim back
   toward the target, with the reason written in the Call column. Holdings under the ceiling are unchanged.
2. test/test_action_consistency.py: it read the first "ITC" row on the whole page, which can be the "What to do now"
   card. It now reads only the rebalance table (the one with a Call column).

Replace these two files in your repo, commit, push, then run Live check with https://dalallens.juinaturals.com.
