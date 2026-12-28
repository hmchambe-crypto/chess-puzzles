// A practice session: a list of steps done one after another. Today's session
// is saved, so it carries on where it was left.
//
// Steps: { k: 'back' } a puzzle that comes back, { k: 'new', s: skill } a new
// puzzle, { k: 'drill', s: skill } one "stay safe" question, { k: 'squares' } a
// round of squares, { k: 'own', p: puzzle } a moment from one of your games,
// { k: 'line' } an opening line that is due to be played from memory.

import { dayKey } from './learn.js';
import { skill } from './skills.js';

const COMEBACKS = 4;  // at most, in today's session
const LINES = 2;      // opening lines, at most
const SKILL_STEPS = 6;

/** Mixing patterns makes you work out which one it is, which is what helps in a game. */
function mixed(ids, count) {
  return Array.from({ length: count }, (_, i) => ({ k: 'new', s: ids[i % ids.length] }));
}

/** lines: how many opening lines are due. */
export function planToday(learn, lines = 0) {
  const back = Math.min(COMEBACKS, learn.comebacks().length);
  const [a, b, c] = learn.focus(3);
  const [drill] = learn.focus(1, ['drill']);
  return [
    ...Array(back).fill({ k: 'back' }),
    ...Array(Math.min(LINES, lines)).fill({ k: 'line' }),
    ...mixed([a, b, a, b, c], back > 2 ? 5 : 6),
    ...Array(3).fill({ k: 'drill', s: drill || 'safe' }),
    { k: 'squares' },
  ];
}

/** Today's session from `state`, planning a new one on a new day. */
export function today(state, learn, lines = 0) {
  const date = dayKey(Date.now());
  // Until the first step is done, the plan follows what has happened since, like a game that was just played.
  if (state.today?.date !== date || !state.today.i) {
    const steps = planToday(learn, lines);
    if (state.today?.date !== date || JSON.stringify(steps) !== JSON.stringify(state.today.steps)) state.today = { date, steps, i: 0, right: 0 };
  }
  return { ...describe('Today', 'today'), kind: 'today', data: state.today };
}

const describe = (title, home) => ({ title, home, levels: {} });

export function skillSession(id, home) {
  const s = skill(id);
  const steps = s.kind === 'squares' ? [{ k: 'squares', s: id }]
    : Array(SKILL_STEPS).fill({ k: s.kind === 'drill' ? 'drill' : 'new', s: id });
  return { ...describe(s.name, home), kind: 'skill', skill: id, data: { steps, i: 0, right: 0 } };
}

export function comebackSession(count, home) {
  return { ...describe('Comebacks', home), kind: 'back', data: { steps: Array(Math.min(10, count)).fill({ k: 'back' }), i: 0, right: 0 } };
}

export function lessonSession(puzzle, home) {
  return { ...describe('From your game', home), kind: 'lesson', data: { steps: [{ k: 'own', p: puzzle }], i: 0, right: 0 } };
}

/** The daily puzzle (js/daily.js), or an earlier day's. */
export function dailySession(puzzle, home, title = 'Daily puzzle') {
  return { ...describe(title, home), kind: 'daily', data: { steps: [{ k: 'own', p: puzzle }], i: 0, right: 0 } };
}

/** A puzzle missed against the clock (js/speed.js), tried again without one. */
export function reviewSession(puzzle, home) {
  return { ...describe('Missed puzzle', home), kind: 'review', data: { steps: [{ k: 'own', p: puzzle }], i: 0, right: 0 } };
}

/** The coach's puzzles from the player's games, one after another. */
export function ownSession(puzzles, home) {
  return { ...describe('From your games', home), kind: 'own', data: { steps: puzzles.slice(0, 10).map((p) => ({ k: 'own', p })), i: 0, right: 0 } };
}

export const stepOf = (session) => session.data.steps[session.data.i];
export const isDone = (session) => session.data.i >= session.data.steps.length;

/** Today's session in parts, for the list on the Today page: [{ title, note, minutes, count, done }]. */
export function parts(session, learn) {
  const { steps, i } = session.data;
  const out = [];
  steps.forEach((step, n) => {
    const key = step.k === 'drill' ? step.s : step.k;
    let part = out.at(-1);
    if (part?.key !== key) out.push(part = { key, k: step.k, skills: [], count: 0, done: 0 });
    part.count += 1;
    if (step.s && !part.skills.includes(step.s)) part.skills.push(step.s);
    if (n < i) part.done += 1;
  });
  return out.map((p) => {
    const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    if (p.k === 'back') return { ...p, title: 'Comebacks', note: `${many(p.count, 'puzzle')} to try again`, minutes: Math.ceil(p.count * 0.7) };
    if (p.k === 'new') {
      const [a, b] = p.skills.map((id) => skill(id).name);
      return { ...p, title: b ? `${a} and ${b[0].toLowerCase()}${b.slice(1)}` : a, note: `${many(p.count, 'new puzzle')}, mixed up`, minutes: Math.ceil(p.count * 0.7) };
    }
    if (p.k === 'line') return { ...p, title: 'Openings', note: `${many(p.count, 'line')} to play from memory`, minutes: p.count };
    if (p.k === 'drill') return { ...p, title: skill(p.key).name, note: many(p.count, 'quick question'), minutes: 1 };
    const group = learn.squareGroup();
    const weak = learn.weakSquares(group, 3);
    return { ...p, title: 'Squares', note: weak.length ? `${weak.join(', ')} need${weak.length === 1 ? 's' : ''} work` : `${skill(group).name}: ${skill(group).what}`, minutes: 2 };
  });
}
