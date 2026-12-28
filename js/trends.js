// The numbers behind the Progress page: what happened in the last week next to
// the week before, week by week, ratings over time, and a short summary in
// words of what got better and what to work on next. Rules only, no AI.
// Everything comes from what js/learn.js already remembers.

import { dayKey } from './learn.js';
import { SKILLS, skill } from './skills.js';

const DAY = 86400000;
const WEEK = 7 * DAY;

/** The ratings that can be followed: the puzzle rating, then one for each type of game. */
export const RATING_KINDS = [['puzzle', 'Puzzles'], ['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['classical', 'Classical'], ['daily', 'Daily']];
export const ratingName = (kind) => RATING_KINDS.find(([k]) => k === kind)?.[1] || kind;

const noon = (t, n = 0) => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
const dayStart = (t, n = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
const mondayOf = (t) => dayStart(t, -((new Date(t).getDay() + 6) % 7));
export const dateLabel = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const round1 = (n) => Math.round(n * 10) / 10;
const lower = (name) => name.replace(/^[A-Z]/, (c) => c.toLowerCase());

/**
 * What happened from `from` up to (not including) `to`:
 * { days: days practiced, puzzles: finished, tries, right, pct: right first try or null,
 *   games, won, lost, drawn, misses: costly moves found in those games, perGame: or null }
 */
export function span(d, from, to) {
  const out = { days: 0, puzzles: 0, tries: 0, right: 0, pct: null, games: 0, won: 0, lost: 0, drawn: 0, misses: 0, perGame: null };
  for (let t = noon(from); t < to; t = noon(t, 1)) {
    const n = d.days[dayKey(t)] || 0;
    if (n) out.days += 1;
    out.puzzles += n;
  }
  for (const e of d.log) {
    if (e.src === 'game' || e.at < from || e.at >= to) continue;
    out.tries += 1;
    if (e.ok) out.right += 1;
  }
  for (const g of Object.values(d.games)) {
    if (g.at < from || g.at >= to) continue;
    out.games += 1;
    out[{ win: 'won', loss: 'lost' }[g.result] || 'drawn'] += 1;
    out.misses += g.misses || 0;
  }
  if (out.tries) out.pct = Math.round((out.right / out.tries) * 100);
  if (out.games) out.perGame = round1(out.misses / out.games);
  return out;
}

/** The last seven days (today included) and the seven before. */
export function lastWeeks(d, now = Date.now()) {
  const end = dayStart(now, 1);
  const mid = dayStart(now, -6);
  return { now: span(d, mid, end), before: span(d, dayStart(now, -13), mid), from: mid };
}

/** Monday-to-Sunday weeks, oldest first: [{ start, label, current, ...span }]. */
export function weekly(d, now = Date.now(), count = 8) {
  const monday = mondayOf(now);
  return Array.from({ length: count }, (_, i) => {
    const start = dayStart(monday, -7 * (count - 1 - i));
    return { start, label: dateLabel(start), current: i === count - 1, ...span(d, start, dayStart(start, 7)) };
  });
}

/** One rating over time, oldest first: [{ t: noon of that day, v }]. */
export function ratingSeries(d, kind) {
  return Object.entries(d.trend || {})
    .filter(([, day]) => Number.isFinite(day[kind]))
    .map(([key, day]) => ({ t: noon(new Date(`${key}T12:00:00`).getTime()), v: day[kind] }))
    .sort((a, b) => a.t - b.t);
}

/** How far a rating moved in the last `days` days, or null if it wasn't being followed that long ago. */
export function ratingChange(series, now = Date.now(), days = 7) {
  if (series.length < 2) return null;
  const cut = dayStart(now, -days + 1);
  const before = series.filter((p) => p.t < cut).at(-1);
  // Followed for less than that: count from the first day there is.
  const from = before || series[0];
  const last = series.at(-1);
  return from === last ? null : { change: last.v - from.v, since: from.t, whole: Boolean(before) };
}

/** The last analyzed games, oldest first: [{ at, vs, result, misses }]. */
export function recentGames(d, count = 12) {
  return Object.values(d.games).sort((a, b) => a.at - b.at).slice(-count)
    .map((g) => ({ at: g.at, vs: g.vs, result: g.result, misses: g.misses || 0 }));
}

/** Skills answered right more often this week than in the three weeks before: [{ id, now: [right, tries], before }], most improved first. */
export function improvedSkills(d, now = Date.now()) {
  const mid = dayStart(now, -6), start = dayStart(now, -27);
  const by = new Map();
  for (const e of d.log) {
    if (e.src === 'game' || e.at < start || !skill(e.s)) continue;
    if (!by.has(e.s)) by.set(e.s, { id: e.s, now: [0, 0], before: [0, 0] });
    const part = by.get(e.s)[e.at >= mid ? 'now' : 'before'];
    part[1] += 1;
    if (e.ok) part[0] += 1;
  }
  const share = ([right, tries]) => right / tries;
  return [...by.values()]
    .filter((s) => s.now[1] >= 4 && s.before[1] >= 4 && share(s.now) - share(s.before) >= 0.15)
    .sort((a, b) => (share(b.now) - share(b.before)) - (share(a.now) - share(a.before)));
}

/**
 * The week in words. better: sentences about what improved. next: what to work
 * on, [{ text, act, id, button }] where act and id are a button for the page
 * (see `act` in js/app.js), if there is something to press.
 */
export function summary(learn, now = Date.now()) {
  const d = learn.d;
  const { now: week, before } = lastWeeks(d, now);
  const better = [];
  const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // The game ratings first: they're what the goal is about.
  for (const [kind, name] of [...RATING_KINDS.slice(1), RATING_KINDS[0]]) {
    const series = ratingSeries(d, kind);
    const moved = ratingChange(series, now);
    if (moved?.change > 0) {
      const label = kind === 'puzzle' ? 'puzzle rating' : `${name.toLowerCase()} rating`;
      better.push(`Your ${label} went up ${many(moved.change, 'point')}${moved.whole ? '' : ` since ${dateLabel(moved.since)}`}, to ${series.at(-1).v}.`);
    }
  }
  if (week.games >= 2 && before.games >= 2 && week.perGame < before.perGame) {
    better.push(`Fewer costly moves in your games: ${week.perGame} a game, down from ${before.perGame}.`);
  }
  if (week.tries >= 10 && before.tries >= 10 && week.pct - before.pct >= 5) {
    better.push(`You got ${week.pct}% of puzzles right first try, up from ${before.pct}%.`);
  }
  for (const s of improvedSkills(d, now).slice(0, 2)) {
    better.push(`You’re getting better at ${lower(skill(s.id).name)}: ${s.now[0]} of ${s.now[1]} right, up from ${s.before[0]} of ${s.before[1]}.`);
  }
  if (before.days && week.days > before.days) better.push(`You practiced on ${many(week.days, 'day')}, up from ${before.days}.`);
  const streak = learn.streak(now);
  if (streak >= 3) better.push(`${streak} days in a row.`);

  const next = [];
  const [weak] = learn.weakSpots(now);
  if (weak) {
    const name = skill(weak.id).name;
    next.push({
      text: weak.games ? `${name} cost you the most: ${many(weak.games, 'time')} in your games.` : `${name} is the one you miss most in practice.`,
      act: 'skill', id: weak.id, button: 'Practice',
    });
  }
  const timed = ['rapid', 'blitz', 'bullet', 'classical'].some((kind) => ratingSeries(d, kind).length);
  if (!week.games) {
    next.push({
      text: timed ? 'No games in the last 7 days. Your rapid and blitz ratings only move when you play timed games.'
        : 'No games in the last 7 days. Each game you finish is checked for the moves that cost you most.',
      act: 'coach-game', button: 'Play',
    });
  }
  const due = learn.comebacks(now).length;
  if (due) next.push({ text: `${many(due, 'puzzle')} you missed ${due === 1 ? 'is' : 'are'} ready to try again.`, act: 'comebacks', button: 'Start' });
  const fading = SKILLS.map((s) => ({ id: s.id, days: learn.fading(s.id, now) })).filter((s) => s.days && s.id !== weak?.id).sort((a, b) => b.days - a.days)[0];
  if (fading) next.push({ text: `${skill(fading.id).name} is fading: not practiced for ${fading.days} days.`, act: 'skill', id: fading.id, button: 'Review' });
  if (week.days < 4) next.push({ text: `You practiced on ${many(week.days, 'day')} out of the last 7. A little on most days works better than a lot on one.` });

  return { better: better.slice(0, 4), next: next.slice(0, 3), week, before };
}
