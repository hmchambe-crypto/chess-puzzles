#!/usr/bin/env python3
"""Pick a balanced set of puzzles from the Lichess puzzle database.

The Lichess puzzle database (https://database.lichess.org/#puzzles) is
released under CC0. This script reads the decompressed CSV on stdin and
writes puzzles/puzzles.json, keeping well-rated, popular puzzles spread
evenly across difficulty levels.

Usage:
  zstdcat lichess_db_puzzle.csv.zst | python3 scripts/build_puzzles.py [--count 6000]
"""
import argparse
import csv
import datetime
import json
import random
import sys

MIN_RATING, MAX_RATING, BUCKET = 400, 2900, 100


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=6000, help="total puzzles to keep")
    ap.add_argument("--out", default="puzzles/puzzles.json")
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--min-popularity", type=int, default=85)
    ap.add_argument("--min-plays", type=int, default=300)
    ap.add_argument("--max-deviation", type=int, default=90)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    buckets = (MAX_RATING - MIN_RATING) // BUCKET
    per_bucket = max(1, args.count // buckets)
    # Reservoir sampling per rating bucket keeps memory small on a 4M-row file.
    reservoirs = [[] for _ in range(buckets)]
    seen = [0] * buckets

    reader = csv.reader(sys.stdin)
    header = next(reader)
    col = {name: i for i, name in enumerate(header)}
    for row in reader:
        try:
            rating = int(row[col["Rating"]])
            if not (MIN_RATING <= rating < MAX_RATING):
                continue
            if int(row[col["Popularity"]]) < args.min_popularity:
                continue
            if int(row[col["NbPlays"]]) < args.min_plays:
                continue
            if int(row[col["RatingDeviation"]]) > args.max_deviation:
                continue
        except (ValueError, IndexError):
            continue
        b = (rating - MIN_RATING) // BUCKET
        seen[b] += 1
        item = [row[col["PuzzleId"]], row[col["FEN"]], row[col["Moves"]], rating, row[col["Themes"]]]
        res = reservoirs[b]
        if len(res) < per_bucket:
            res.append(item)
        else:
            j = rng.randrange(seen[b])
            if j < per_bucket:
                res[j] = item

    puzzles = sorted((p for res in reservoirs for p in res), key=lambda p: p[3])
    out = {
        "source": "Lichess puzzle database (CC0), https://database.lichess.org/#puzzles",
        "generated": datetime.date.today().isoformat(),
        "format": ["id", "fen", "moves", "rating", "themes"],
        "count": len(puzzles),
        "puzzles": puzzles,
    }
    with open(args.out, "w") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"Wrote {len(puzzles)} puzzles to {args.out}", file=sys.stderr)
    for i, n in enumerate(seen):
        lo = MIN_RATING + i * BUCKET
        print(f"  {lo}-{lo + BUCKET - 1}: kept {len(reservoirs[i])} of {n}", file=sys.stderr)


if __name__ == "__main__":
    main()
