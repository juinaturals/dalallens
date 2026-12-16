"""History sharding tests: the move is complete, safe to repeat, and the folder rule matches the code. Offline."""
import sys, tempfile, gzip
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import shard_history as S
import bhav_universe as B

fails = 0
def check(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m); fails += 0 if c else 1

check(S.shard_of("ITC") == "I" and S.shard_of("3MINDIA") == "0-9" and S.shard_of("_26M") == "_", "folder rule: letter, digit, other")
check(B.shard_of("ITC") == S.shard_of("ITC") and B.shard_of("3MINDIA") == S.shard_of("3MINDIA"), "bhav and history use the same rule")

with tempfile.TemporaryDirectory() as d:
    root = Path(d) / "history"
    (root / "bhav").mkdir(parents=True)
    for n in ["ITC", "IDX_NSEI", "3MINDIA", "M_26M"]:
        (root / f"{n}.json.gz").write_bytes(b"x")
    (root / "progress.json").write_text("{}")
    for n in ["KEEP", "ZZZ"]:
        (root / "bhav" / f"{n}.json.gz").write_bytes(b"x")
    moved, _ = S.move_flat(root)
    check(moved == 4 and (root / "I" / "ITC.json.gz").exists() and (root / "I" / "IDX_NSEI.json.gz").exists(), "history files move into their letter folders")
    check((root / "0-9" / "3MINDIA.json.gz").exists() and (root / "M" / "M_26M.json.gz").exists(), "digits and symbols go to 0-9 and their letter")
    check((root / "progress.json").exists(), "progress.json is not moved")
    mv2, _ = S.move_flat(root / "bhav")
    check(mv2 == 2 and (root / "bhav" / "K" / "KEEP.json.gz").exists(), "bhav files move into their letter folders")
    again, _ = S.move_flat(root)
    check(again == 0, "running the move again changes nothing")

# a file already inside a letter folder, but the wrong one, is moved to the right one
with tempfile.TemporaryDirectory() as d:
    root = Path(d) / "history"
    (root / "0-9").mkdir(parents=True); (root / "I").mkdir()
    (root / "0-9" / "IDX_NSEI.json.gz").write_bytes(b"x")       # the real case: the Nifty in 0-9
    (root / "0-9" / "3MINDIA.json.gz").write_bytes(b"x")        # correctly placed, must stay
    (root / "I" / "ITC.json.gz").write_bytes(b"x")              # correctly placed, must stay
    (root / "I" / "3PLAND.json.gz").write_bytes(b"x"); (root / "0-9" / "3PLAND.json.gz").write_bytes(b"y")   # stray duplicate
    (root / "bhav").mkdir()
    mv, dup = S.fix_misplaced(root)
    check(mv == 1 and (root / "I" / "IDX_NSEI.json.gz").exists() and not (root / "0-9" / "IDX_NSEI.json.gz").exists(), "a file in the wrong letter folder is moved to the right one")
    check(dup == 1 and (root / "0-9" / "3PLAND.json.gz").exists() and not (root / "I" / "3PLAND.json.gz").exists(), "a stray duplicate is dropped, the right copy stays")
    check((root / "0-9" / "3MINDIA.json.gz").exists() and (root / "I" / "ITC.json.gz").exists(), "correctly placed files are not touched")
    check((root / "bhav").is_dir(), "the bhav folder is not treated as a letter folder")
    check(S.fix_misplaced(root) == (0, 0), "running the fix again changes nothing")

print("0 failure(s)" if not fails else f"{fails} failure(s)")
sys.exit(1 if fails else 0)
