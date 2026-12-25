// Loads the bundled puzzle set, picks puzzles near the player's rating, and
// works out how much each result is worth (a simple Elo system).

export const FOCUS_OPTIONS = [
  ['all', 'Everything'],
  ['mateIn1', 'Mate in 1'],
  ['mateIn2', 'Mate in 2'],
  ['mateIn3', 'Mate in 3+'],
  ['fork', 'Forks'],
  ['pin', 'Pins'],
  ['skewer', 'Skewers'],
  ['discoveredAttack', 'Discovered attacks'],
  ['hangingPiece', 'Hanging pieces'],
  ['sacrifice', 'Sacrifices'],
  ['endgame', 'Endgames'],
  ['opening', 'Openings'],
  ['short', 'Short puzzles'],
  ['long', 'Long puzzles'],
];

let all = [];

export async function loadPuzzles() {
  const res = await fetch(new URL('../puzzles/puzzles.json', import.meta.url));
  if (!res.ok) throw new Error(`Could not load puzzles (${res.status})`);
  const data = await res.json();
  all = data.puzzles.map(([id, fen, moves, rating, themes]) => ({
    id,
    fen,
    moves: moves.split(' '),
    rating,
    themes: themes ? themes.split(' ') : [],
  }));
  return all;
}

function matchesFocus(p, focus) {
  if (focus === 'all') return true;
  if (focus === 'mateIn3') return p.themes.some((t) => /^mateIn[3-9]$/.test(t));
  return p.themes.includes(focus);
}

export function countForFocus(focus) {
  return all.filter((p) => matchesFocus(p, focus)).length;
}

/** Picks an unseen puzzle close to the rating, widening the search as needed. */
export function pickPuzzle(state) {
  let pool = all.filter((p) => matchesFocus(p, state.settings.focus));
  if (pool.length === 0) pool = all;
  const seen = new Set(state.seen);
  let fresh = pool.filter((p) => !seen.has(p.id));
  if (fresh.length === 0) {
    // Everything in this focus has been seen: allow repeats.
    state.seen = [];
    fresh = pool;
  }
  const target = state.rating;
  for (let w = 75; w <= 3000; w *= 2) {
    const near = fresh.filter((p) => Math.abs(p.rating - target) <= w);
    if (near.length >= 8 || w >= 1200) {
      const list = near.length ? near : fresh;
      return list[Math.floor(Math.random() * list.length)];
    }
  }
  return fresh[Math.floor(Math.random() * fresh.length)];
}

/**
 * How much the rating changes for a result:
 * 'win' (solved clean), 'assist' (solved after a hint) or 'loss'.
 * sync_puzzles in supabase/migrations works out the same for the player's account.
 */
export function ratingChange(state, puzzle, result) {
  const k = Math.max(16, 48 - state.sinceStart * 2); // moves fast at first, then settles
  const expected = 1 / (1 + 10 ** ((puzzle.rating - state.rating) / 400));
  if (result === 'loss') return Math.min(-1, Math.round(-k * expected));
  return Math.max(1, Math.round((k * (1 - expected)) / (result === 'assist' ? 2 : 1)));
}
