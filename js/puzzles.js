// Loads the bundled puzzle set, picks puzzles near the player's rating, and
// updates the rating after each puzzle (a simple Elo system).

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

const SEEN_LIMIT = 1500;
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
 * Records a result and updates rating and streak.
 * result: 'win' (solved clean), 'assist' (solved after a hint), 'loss'.
 */
export function recordResult(state, puzzle, result) {
  const k = Math.max(16, 48 - state.games * 2); // moves fast at first, then settles
  const expected = 1 / (1 + 10 ** ((puzzle.rating - state.rating) / 400));
  let delta = 0;
  if (result === 'win') delta = Math.round(k * (1 - expected));
  else if (result === 'assist') delta = Math.round((k * (1 - expected)) / 2);
  else delta = Math.round(k * (0 - expected));
  if (result !== 'loss') delta = Math.max(delta, 1);
  else delta = Math.min(delta, -1);

  state.rating = Math.min(3000, Math.max(400, state.rating + delta));
  state.games += 1;
  if (result === 'loss') {
    state.failed += 1;
    state.streak = 0;
  } else {
    state.solved += 1;
    state.streak += 1;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
  }
  state.seen.push(puzzle.id);
  if (state.seen.length > SEEN_LIMIT) state.seen.splice(0, state.seen.length - SEEN_LIMIT);
  state.history.unshift({ id: puzzle.id, result, delta, rating: puzzle.rating });
  state.history.length = Math.min(state.history.length, 30);
  return delta;
}
