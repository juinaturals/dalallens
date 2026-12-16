"""One-off move: puts the flat history files into folders by first letter (0-9 for digits, _ for anything else).
  history/*.json.gz           -> history/<shard>/*.json.gz      (Stage 1 price files)
  history/bhav/*.json.gz      -> history/bhav/<shard>/*.json.gz  (Stage 2 per-stock files)
Safe to run again: files already in a folder are not touched. progress.json and bhav_index.json stay where they are.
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


def main(root: Path = Path("history")) -> tuple[int, int]:
    a, b = move_flat(root)
    c, d = move_flat(root / "bhav")
    print(f"history: moved {a}, removed {b} duplicates; history/bhav: moved {c}, removed {d} duplicates")
    return a + c, b + d


if __name__ == "__main__":
    main()
