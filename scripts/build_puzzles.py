#!/usr/bin/env python3
"""Pick a balanced set of puzzles from the Lichess puzzle database.

The Lichess puzzle database (https://database.lichess.org/#puzzles) is
released under CC0. This script reads the decompressed CSV on stdin and
writes puzzles/puzzles.json, keeping well-rated, popular puzzles spread
across difficulty levels and across patterns.

Most easy puzzles in the database are checkmates, so a plain random pick
gives a beginner hardly any forks or pins. Each rating step therefore has a
place for every pattern, and there are more puzzles at the lower levels.

Usage:
  zstdcat lichess_db_puzzle.csv.zst | python3 scripts/build_puzzles.py [--count 7600]
"""
import argparse
import csv
import datetime
import json
import random
import sys

MIN_RATING, MAX_RATING, BUCKET = 400, 2900, 100
EASY_BELOW = 1500  # rating steps under this get EASY_WEIGHT times as many puzzles
EASY_WEIGHT = 3.3

# The pattern a puzzle teaches (the first match wins; the same order as in
# js/skills.js) and its share of each rating step.
PATTERNS = [
    ("mate1", {"mateIn1"}, 0.10),
    ("backrank", {"backRankMate"}, 0.06),
    ("mate2", {"mateIn2"}, 0.08),
    ("mate3", {"mateIn3", "mateIn4", "mateIn5"}, 0.05),
    ("fork", {"fork"}, 0.17),
    ("pin", {"pin"}, 0.11),
    ("skewer", {"skewer"}, 0.07),
    ("discovered", {"discoveredAttack", "doubleCheck", "discoveredCheck"}, 0.08),
    ("passed", {"promotion", "advancedPawn", "pawnEndgame"}, 0.06),
    ("loose", {"hangingPiece", "trappedPiece"}, 0.14),
    ("combo", None, 0.08),
]


def pattern_of(themes):
    have = set(themes.split())
    if "backRankMate" in have:
        return "backrank"
    for name, wanted, _ in PATTERNS:
        if wanted is None or have & wanted:
            return name


def share_out(room, sizes):
    """Splits `room` places by the patterns' shares; places a scarce pattern can't fill go to the others."""
    taken = {name: 0 for name, _, _ in PATTERNS}
    while room > 0:
        open_ = [(n, w) for n, _, w in PATTERNS if taken[n] < sizes[n]]
        if not open_:
            break
        total = sum(w for _, w in open_)
        before = room
        for name, weight in open_:
            n = min(sizes[name] - taken[name], max(1, round(before * weight / total)), room)
            taken[name] += n
            room -= n
    return taken


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=7600, help="total puzzles to keep")
    ap.add_argument("--out", default="puzzles/puzzles.json")
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--min-popularity", type=int, default=85)
    ap.add_argument("--min-plays", type=int, default=300)
    ap.add_argument("--max-deviation", type=int, default=90)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    buckets = (MAX_RATING - MIN_RATING) // BUCKET
    weights = [EASY_WEIGHT if MIN_RATING + i * BUCKET < EASY_BELOW else 1 for i in range(buckets)]
    places = [max(1, round(args.count * w / sum(weights))) for w in weights]
    # Reservoir sampling per rating step and pattern keeps memory small on a big file.
    names = [name for name, _, _ in PATTERNS]
    reservoirs = [{n: [] for n in names} for _ in range(buckets)]
    seen = [dict.fromkeys(names, 0) for _ in range(buckets)]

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
        name = pattern_of(row[col["Themes"]])
        seen[b][name] += 1
        item = [row[col["PuzzleId"]], row[col["FEN"]], row[col["Moves"]], rating, row[col["Themes"]]]
        res = reservoirs[b][name]
        if len(res) < places[b]:
            res.append(item)
        else:
            j = rng.randrange(seen[b][name])
            if j < places[b]:
                res[j] = item

    kept = [share_out(places[b], {n: len(reservoirs[b][n]) for n in names}) for b in range(buckets)]
    picked = []
    for b in range(buckets):
        for n in names:
            picked += rng.sample(reservoirs[b][n], kept[b][n])

    puzzles = sorted(picked, key=lambda p: p[3])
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
    for i, counts in enumerate(kept):
        lo = MIN_RATING + i * BUCKET
        detail = " ".join(f"{n}:{k}" for n, k in counts.items())
        print(f"  {lo}-{lo + BUCKET - 1}: kept {sum(counts.values())} of {sum(seen[i].values())}  {detail}", file=sys.stderr)


if __name__ == "__main__":
    main()
