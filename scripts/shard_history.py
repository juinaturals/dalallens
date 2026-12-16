"""One-off move: puts the flat history files into folders by first letter (0-9 for digits, _ for anything else).
  history/*.json.gz           -> history/<shard>/*.json.gz      (Stage 1 price files)
  history/bhav/*.json.gz      -> history/bhav/<shard>/*.json.gz  (Stage 2 per-stock files)
Also moves a file that is in the wrong letter folder to the right one. Safe to run again. progress.json and bhav_index.json stay where they are.
Usage: python3 scripts/shard_history.py
"""
from pathlib import Path


def shard_of(name: str) -> str:
    c = name[:1].upper()
    if c.isascii() and c.isalpha():
        return c
    return "0-9" if c.isdigit() else "_"


def move_flat(folder: Path) -> tuple[int, int]:
    moved = skipped = 0
    if not folder.exists():
        return moved, skipped
    for f in sorted(folder.glob("*.json.gz")):          # only the flat files directly in this folder
        dest = folder / shard_of(f.name.removesuffix(".json.gz")) / f.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            f.unlink(); skipped += 1                      # already moved earlier: drop the stale copy
        else:
            f.rename(dest); moved += 1
    return moved, skipped


def is_shard_name(name: str) -> bool:
    return name == "0-9" or name == "_" or (len(name) == 1 and name.isascii() and name.isalpha() and name.isupper())


def fix_misplaced(folder: Path) -> tuple[int, int]:
    """Files that already sit in a letter folder but in the wrong one (for example IDX_NSEI.json.gz in 0-9) go to
    the folder the rule gives them. Safe to run again."""
    moved = skipped = 0
    if not folder.exists():
        return moved, skipped
    for sub in sorted(p for p in folder.iterdir() if p.is_dir() and is_shard_name(p.name)):
        for f in sorted(sub.glob("*.json.gz")):
            right = shard_of(f.name.removesuffix(".json.gz"))
            if right == sub.name:
                continue
            dest = folder / right / f.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists():
                f.unlink(); skipped += 1                  # the right copy is already there: drop the stray one
            else:
                f.rename(dest); moved += 1
    return moved, skipped


def main(root: Path = Path("history")) -> tuple[int, int]:
    a, b = move_flat(root)
    c, d = move_flat(root / "bhav")
    e, f = fix_misplaced(root)
    g, h = fix_misplaced(root / "bhav")
    print(f"history: moved {a}, removed {b} duplicates; history/bhav: moved {c}, removed {d} duplicates; "
          f"misplaced fixed: {e} in history, {g} in history/bhav (stray duplicates removed: {f + h})")
    return a + c + e + g, b + d + f + h


if __name__ == "__main__":
    main()
