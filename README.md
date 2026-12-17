# Shrink the history folder from your iPhone

You do not need a computer. GitHub runs everything for you.

## What you will do
Five files go into your GitHub repo. Then you press one button.

## Step 1: add or replace these files on github.com
Open github.com in Safari, go to your DalalLens repo, and use "Add file" → "Create new file" (or open an existing file and tap the pencil icon). Paste the content from the files below.

1. `scripts/pack_history.py`  (new)
2. `.gitignore`  (new, or replace the existing one)
3. `.github/workflows/history-pack.yml`  (new)
4. `.github/workflows/history-fetch.yml`  (replace; it now packs and commits compact files on each run)
5. `public/history-codec.js`  (optional; the browser reader for the packed files)

Tip: use "Request desktop website" in Safari's aA menu if the editor is hard to use on the phone.

## Step 2: run the cleanup once
1. Open the GitHub app or github.com and go to the **Actions** tab.
2. Choose **"History pack (one-time cleanup, then run whenever you like)"**.
3. Tap **Run workflow**, then **Run workflow** again.
4. Wait about 3 to 5 minutes until it shows a green tick.

The run packs every stock into `packed/`, checks each file, stops git tracking the 9,800 raw files, and commits the result.

## Step 3: check it worked
In the repo, `packed/` now exists and `history/` only has `progress.json` and `bhav_index.json`. The raw files are still on the runner, but git ignores them from now on.

## What future runs do
- **History fetch** (the existing workflow) fetches the next batch, packs the new stocks, and commits only the packed files, so each run stays small.
- Nothing else to do.

## Things to know
- The raw files still exist in old git commits, so the `.git` folder stays big. Removing them from old commits needs a computer (`git filter-repo`), so skip that unless you ever get one. Nothing breaks without it.
- Jobs that read raw history (gate study, portfolio backtest, bhav universe) need one extra step before they run. Tell me which workflows you use and I'll write the exact edit for each.
- The `history-shard` workflow is no longer needed.
- Size after packing: about 104 MB across ~6,000 small files, down from 213 MB on disk, and the site downloads only the stock you open.
