// The daily puzzle: one puzzle a day, the same for everyone.
// It is worked out from the date and the puzzles that come with the app, so
// there is nothing to fetch and it works offline. Mondays are the easiest, and
// they get harder until Sunday.
//
// Results are kept with the rest of the learning (js/learn.js), so they follow
// the player's account: learn.d.daily['2026-12-27'] = { r: 'win' | 'assist' | 'loss', at }.

import { dayKey } from './learn.js';
import { allPuzzles } from './puzzles.js';

/** Puzzle ratings for each day of the week, Monday first. */
const BANDS = [[500, 700], [650, 850], [800, 1000], [950, 1150], [1100, 1350], [1300, 1600], [1550, 1900]];
const LONGEST = 6;   // moves in the puzzle's line, counting both sides
const KEEP = 400;    // days of results kept
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const dateOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
/** 0 for Monday to 6 for Sunday. */
const weekday = (key) => (dateOf(key).getDay() + 6) % 7;
/** The day `n` days from the one given. */
const shift = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };

export const todayKey = (now = Date.now()) => dayKey(now);
export const dayName = (key) => DAY_NAMES[weekday(key)];
export const dateWords = (key) => dateOf(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** A number from a string that is the same on every device (FNV-1a). */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

let pools = null;  // the puzzles for each weekday, once the puzzles are loaded

/** The puzzle for a day ('2026-12-27'), or null while the puzzles aren't loaded. */
export function dailyPuzzle(date = todayKey()) {
  const all = allPuzzles();
  if (!all.length) return null;
  pools ||= BANDS.map(([low, high]) => all
    .filter((p) => p.rating >= low && p.rating < high && p.moves.length <= LONGEST)
    .sort((a, b) => (a.id < b.id ? -1 : 1)));  // the order can't depend on how the file is sorted
  const pool = pools[weekday(date)];
  if (!pool.length) return null;
  return { ...pool[hash(`daily ${date}`) % pool.length], daily: date };
}

const results = (learn) => (learn.d.daily ||= {});

/** The first result of a day's puzzle, or null. */
export const dailyResult = (learn, date = todayKey()) => results(learn)[date] || null;

/** Keeps the first result of a day's puzzle. Later tries don't change it. */
export function dailyDone(learn, date, result, now = Date.now()) {
  const days = results(learn);
  if (days[date]) return;
  days[date] = { r: result, at: now };
  for (const key of Object.keys(days).sort().slice(0, -KEEP)) delete days[key];
  learn.save();
}

/** Was the puzzle played on its own day? Catching up later doesn't count toward the run of days. */
const onTime = (key, v) => Boolean(v) && dayKey(v.at) === key;

/** Days in a row the daily puzzle was played on its day. Today can still be open. */
export function dailyStreak(learn, now = Date.now()) {
  const days = results(learn);
  let key = todayKey(now), count = 0;
  if (!onTime(key, days[key])) key = shift(key, -1);
  while (onTime(key, days[key])) { count += 1; key = shift(key, -1); }
  return count;
}

/** The last seven days, oldest first: [{ date, label, today, result }]. */
export function dailyWeek(learn, now = Date.now()) {
  const today = todayKey(now);
  return Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i - 6);
    return { date, label: dayName(date).slice(0, 3), today: date === today, result: results(learn)[date]?.r || null };
  });
}

/** How a result reads, for the pages and the status. */
export const RESULT_WORDS = { win: 'Solved on the first try', assist: 'Solved with a hint', loss: 'Not on the first try' };
