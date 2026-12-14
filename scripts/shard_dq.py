"""One-off migration: move public/dq/SYMBOL.bin into public/dq/<shard>/SYMBOL.bin.

Run once from the repo root (python scripts/shard_dq.py). Safe to run again: files already in a folder are left alone.
Until it runs, dlstore.load_static falls back to the flat file, so the nightly job never loses quarterly history.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dlstore as S  # noqa: E402


def migrate(qdir=None):
    qdir = Path(qdir) if qdir else S.QDIR
    moved = skipped = 0
    for f in sorted(qdir.glob("*.bin")):           # only the flat files at the top level
        sym_name = f.stem
        dest = qdir / S.shard(sym_name) / f.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            f.unlink()                              # already migrated; drop the stale flat copy
            skipped += 1
        else:
            f.rename(dest)
            moved += 1
    return moved, skipped


if __name__ == "__main__":
    m, s = migrate()
    print(f"moved {m} files, removed {s} duplicates")
