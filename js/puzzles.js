// Loads the bundled puzzle set, picks puzzles near the player's rating, and
// works out how much each result is worth (a simple Elo system).

import { skillOf } from './skills.js';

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

/** Every bundled puzzle, easiest first. */
export const allPuzzles = () => all;

/**
 * How often each pattern comes up when nothing special is asked for. Easy
 * puzzles are mostly checkmates, so without this a beginner would see little else.
 */
const MIX = { mate1: 0.12, backrank: 0.06, mate2: 0.08, mate3: 0.03, loose: 0.17, fork: 0.19, pin: 0.1, skewer: 0.06, discovered: 0.07, passed: 0.05, combo: 0.07 };
const TOO_HARD = 250;  // rating points above the player where a pattern is left for later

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

/** An unseen puzzle from `pool`, as close to the player's rating as there is. */
function near(pool, state) {
  const seen = new Set(state.seen);
  const fresh = pool.filter((p) => !seen.has(p.id));
  // Everything here has been seen: allow repeats.
  const from = fresh.length ? fresh : pool;
  const off = (p) => Math.abs(p.rating - state.rating);
  for (const reach of [75, 150, 300, 600]) {
    const list = from.filter((p) => off(p) <= reach);
    if (list.length >= 8) return pick(list);
  }
  return pick([...from].sort((a, b) => off(a) - off(b)).slice(0, 8));
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** A puzzle near the player's rating that teaches one skill. */
export function pickForSkill(state, id) {
  const pool = all.filter((p) => skillOf(p) === id);
  return near(pool.length ? pool : all, state);
}

/** A puzzle for free play: the chosen focus, or a mix of patterns with more of the `weak` ones. */
export function pickPuzzle(state, weak = []) {
  const { focus } = state.settings;
  if (focus !== 'all') {
    const pool = all.filter((p) => matchesFocus(p, focus));
    if (pool.length) return near(pool, state);
  }
  const mix = Object.entries(MIX).map(([id, share]) => [id, weak.includes(id) ? share * 2 : share]);
  while (mix.length) {
    let roll = Math.random() * mix.reduce((sum, [, share]) => sum + share, 0);
    const i = Math.max(0, mix.findIndex(([, share]) => (roll -= share) < 0));
    const [[id]] = mix.splice(i, 1);
    const p = pickForSkill(state, id);
    if (skillOf(p) === id && p.rating <= state.rating + TOO_HARD) return p;
  }
  return near(all, state);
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
