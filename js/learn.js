// What the app remembers about someone's learning: how strong each skill is,
// puzzles that should come back, what went wrong in their own games, which
// squares they know, and the days they practiced. It drives the Today, Practice
// and My sky pages, and follows the player's account (see supabase/migrations/*_learning.sql).

import * as online from './online.js';
import { SKILLS, GROUPS, skill, skillOf } from './skills.js';

const DAY = 86400000;
const BACK_AFTER = [1, 3, 7, 21];          // days until a missed puzzle returns, longer each time it's solved
const LEVEL_POINTS = [1, 4, 8, 13, 20];    // skill points needed for levels 1 to 5
const FADE_AFTER = [3, 5, 7, 14, 21];      // days without practice before a skill at each level fades
const REST_DAYS = 2;                       // a week can skip this many days without breaking the streak
const RECENT = 60 * DAY;                   // how far back weak spots look
const LIMITS = { back: 300, log: 500, games: 80, days: 500, landed: 500 };
/** Practiced first by someone the app knows nothing about yet. */
const FIRST = ['loose', 'safe', 'fork', 'mate1', 'threat', 'pin', 'backrank'];

export const LEVEL_MAX = 5;
/** Tactics landed in real games that earn a skill, and the skills that can be earned that way. */
export const LAND_GOAL = 10;
export const LANDABLE = ['fork', 'pin', 'skewer', 'discovered', 'loose', 'combo', 'passed', 'mate1', 'backrank', 'mate2', 'mate3'];
const SQUARE_KNOWN = 3;  // right answers in a row, roughly

const FRESH = {
  skills: {},   // id -> { p: points, n: times practiced, at }
  back: {},     // puzzle id -> { p: the puzzle, step, due, at, src: 'missed' | 'game' }, or { done, at } once it's learned (gone: its game was taken back)
  log: [],      // what happened: { id, s: skill, ok, src: 'puzzle' | 'drill' | 'game', at, … }
  games: {},    // game id -> summary of an analyzed game
  squares: {},  // 'e4' -> { b: 0 to 4, at }
  days: {},     // '2026-12-25' -> puzzles finished that day
  ahead: { step: 1, best: 0, n: 0, at: 0 },  // the look-ahead ladder (js/ahead.js): the step you're on, and the deepest one solved
  // Opening lessons (js/opening-mode.js). mine: ids of the openings being learned. rating: the game rating typed in, or null.
  // lines: line id -> { st: 1 watched, 2 copied, 3 known from memory, step: place in BACK_AFTER, due, n: times tried from memory, at }
  openings: { mine: [], rating: null, at: 0, lines: {} },
  landed: {},   // game id -> { at, t: { fork: 2, pin: 1 } }: tactics the player landed in that game (js/review.js)
  earned: {},   // skill id -> when its tactic had been landed LAND_GOAL times in games
  daily: {},    // '2026-12-27' -> { r: 'win' | 'assist' | 'loss', at }: the first result of that day's daily puzzle (js/daily.js)
  speed: {},    // puzzles against the clock (js/speed.js): kind -> { best, n: runs, at }
  basics: { done: {}, at: 0 },  // lessons for new players (js/basics-mode.js). done: lesson id -> when it was finished
  // Endgame practice (js/endgame-mode.js): lesson id -> { st: 1 watched, 2 practiced, 3 passed the test, step: place in BACK_AFTER, due, n: tests taken, at }
  endgames: {},
  trend: {},    // '2026-12-25' -> { at, puzzle: 1450, blitz: 480, … }: each rating at the end of that day (js/trends.js)
};

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Noon on the day `n` days from `t`, so clock changes can't skip a day. */
const dayFrom = (t, n) => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
const startOfDay = (t) => new Date(t).setHours(0, 0, 0, 0);
const mondayOf = (t) => dayFrom(t, -((new Date(t).getDay() + 6) % 7));

const FILES = 'abcdefgh';
const box = (files, ranks) => [...files].flatMap((f) => [...ranks].map((r) => f + r));
/** The squares behind each "Know the board" skill, from few to many. */
export const SQUARE_GROUPS = {
  center4: box('de', '45'),
  center16: box('cdef', '3456'),
  side: box(FILES, '1234'),
  all64: box(FILES, '12345678'),
};

export class Learn {
  /** onChange is called after anything changes. */
  constructor({ getState, save, onChange }) {
    Object.assign(this, { getState, saveState: save, onChange });
    this.sendTimer = null;
  }

  get d() {
    const state = this.getState();
    if (!state.learn) state.learn = structuredClone(FRESH);
    return state.learn;
  }

  save() {
    const { d } = this;
    if (d.log.length > LIMITS.log) d.log.splice(0, d.log.length - LIMITS.log);
    trim(d.games, LIMITS.games, (g) => g.at);
    trim(d.back, LIMITS.back, (b) => (b.done ? 0 : 1e15) + b.at);
    if (d.landed) trim(d.landed, LIMITS.landed, (g) => g.at);
    this.saveState();
    this.onChange();
    this.sendSoon();
  }

  // ---------- Skills ----------

  /** 0 (not started) to 5. */
  level(id) {
    const squares = SQUARE_GROUPS[id];
    if (squares) {
      const known = squares.reduce((sum, sq) => sum + Math.min(SQUARE_KNOWN, this.d.squares[sq]?.b || 0), 0);
      return Math.min(LEVEL_MAX, known ? Math.max(1, Math.floor((known / (squares.length * SQUARE_KNOWN)) * LEVEL_MAX)) : 0);
    }
    const points = this.d.skills[id]?.p || 0;
    return LEVEL_POINTS.filter((need) => points >= need).length;
  }

  lastPracticed(id) {
    const squares = SQUARE_GROUPS[id];
    return squares ? Math.max(0, ...squares.map((sq) => this.d.squares[sq]?.at || 0)) : this.d.skills[id]?.at || 0;
  }

  /** Days since a skill was practiced, if it's been too long for its level. Otherwise 0. */
  fading(id, now = Date.now()) {
    const level = this.level(id);
    if (!level) return 0;
    const days = Math.floor((now - this.lastPracticed(id)) / DAY);
    return days >= FADE_AFTER[level - 1] ? days : 0;
  }

  /**
   * Counts practice toward a skill. result: 'win', 'assist' (with a hint) or 'loss'.
   * Returns the new level if it went up.
   */
  practice(id, result, entry = {}, now = Date.now()) {
    const was = this.level(id);
    const s = (this.d.skills[id] ||= { p: 0, n: 0, at: 0 });
    s.p = Math.max(0, Math.min(LEVEL_POINTS.at(-1), s.p + { win: 1, assist: 0.5, loss: -1 }[result]));
    s.n += 1;
    s.at = now;
    this.d.log.push({ id: newId(), s: id, ok: result === 'win', src: 'puzzle', at: now, ...entry });
    this.save();
    const level = this.level(id);
    return level > was ? level : 0;
  }

  // ---------- Puzzles ----------

  /** Records a puzzle's first result, and plans when it comes back. secs: how long it was thought about, when that was timed. */
  puzzleDone(puzzle, result, now = Date.now(), secs = null) {
    const { back } = this.d;
    const waiting = back[puzzle.id];
    if (result !== 'win') {
      const { id, fen, moves, rating, themes, ok, skill: s, own } = puzzle;
      back[id] = { p: { id, fen, moves, rating, themes, ok, skill: s, own }, step: 0, due: startOfDay(dayFrom(now, BACK_AFTER[0])), at: now, src: waiting?.src || 'missed' };
    } else if (waiting && !waiting.done && waiting.due <= now) {
      // Solving it before it's due is extra practice, and leaves the plan as it is.
      const step = waiting.step + 1;
      // Learned. Puzzles from the player's own games are kept, to look at again.
      if (step >= BACK_AFTER.length) back[puzzle.id] = { done: true, at: now, ...(waiting.p?.own ? { p: waiting.p, src: waiting.src } : {}) };
      else Object.assign(waiting, { step, due: startOfDay(dayFrom(now, BACK_AFTER[step])), at: now });
    }
    return this.practice(skillOf(puzzle), result, { src: 'puzzle', ...(secs ? { t: secs } : {}) }, now);
  }

  /** When a puzzle comes back, in words ("tomorrow"), or ''. */
  comesBack(id, now = Date.now()) {
    const b = this.d.back[id];
    if (!b || b.done) return '';
    const days = Math.round((dayFrom(b.due, 0) - dayFrom(now, 0)) / DAY);
    return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  }

  /** Puzzles waiting to come back now: from your games first, then the longest overdue. */
  comebacks(now = Date.now()) {
    return Object.values(this.d.back)
      .filter((b) => !b.done && b.due <= now)
      .sort((a, b) => (b.src === 'game') - (a.src === 'game') || a.due - b.due);
  }

  /** Puzzles the coach made from the player's games: the ones due first, then those still to come back, then the learned ones. */
  fromGames(now = Date.now()) {
    const turn = (b) => (b.done ? 2 : b.due <= now ? 0 : 1);
    return Object.values(this.d.back).filter((b) => b.p?.own)
      .sort((a, b) => turn(a) - turn(b) || (a.done ? b.at - a.at : a.due - b.due));
  }

  /** How many puzzles come back when, and how many are learned: { today, tomorrow, week, later, learned }. */
  schedule(now = Date.now()) {
    const out = { today: 0, tomorrow: 0, week: 0, later: 0, learned: 0 };
    for (const b of Object.values(this.d.back)) {
      if (b.done) { if (!b.gone) out.learned += 1; continue; }
      const days = Math.round((dayFrom(b.due, 0) - dayFrom(now, 0)) / DAY);
      out[days <= 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 7 ? 'week' : 'later'] += 1;
    }
    return out;
  }

  // ---------- Look ahead ----------

  /** The look-ahead ladder: { step, best, n: puzzles tried, at }. */
  get ahead() {
    return (this.d.ahead ||= structuredClone(FRESH.ahead));
  }

  /** A look-ahead puzzle is over: up a step when it was right, down one when it wasn't. `top` is the last step there is. */
  aheadDone(ok, top, now = Date.now()) {
    const a = this.ahead;
    const step = Math.min(a.step, top);
    if (ok) a.best = Math.max(a.best, step);
    a.step = ok ? Math.min(top, step + 1) : Math.max(1, step - 1);
    a.n += 1;
    a.at = now;
    this.countDay(now);
    return a;
  }

  // ---------- Chess basics ----------

  /** The lessons for new players: { done: lesson id -> when, at }. */
  get basics() {
    return (this.d.basics ||= structuredClone(FRESH.basics));
  }

  basicsDone(id, now = Date.now()) {
    this.basics.done[id] ||= now;
    this.basics.at = now;
    this.save();
  }

  // ---------- Openings ----------

  get openings() {
    return (this.d.openings ||= structuredClone(FRESH.openings));
  }

  /** How far a line has been learned: { st, step, due, n, at }. */
  line(id) {
    return this.openings.lines[id] || { st: 0, step: 0, due: 0, n: 0, at: 0 };
  }

  /** A line has been watched (1) or copied (2). */
  lineSeen(id, st, now = Date.now()) {
    const l = (this.openings.lines[id] ||= this.line(id));
    l.st = Math.max(l.st, st);
    l.at = now;
    this.save();
  }

  /**
   * A line was played from memory. Without a mistake it is known, and comes back after 1, 3, 7 and 21 days.
   * With one, a known line comes back tomorrow, and a new one isn't known yet.
   */
  lineRecalled(id, clean, now = Date.now()) {
    const l = (this.openings.lines[id] ||= this.line(id));
    if (clean) {
      l.step = l.st === 3 ? Math.min(BACK_AFTER.length - 1, l.step + 1) : 0;
      l.st = 3;
    } else {
      l.step = 0;
      l.st = Math.max(l.st, 2);
    }
    l.due = startOfDay(dayFrom(now, BACK_AFTER[l.step]));
    l.n += 1;
    l.at = now;
    this.countDay(now);
  }

  /** Ids of the known lines that are due to be played from memory again, longest overdue first. */
  linesDue(now = Date.now()) {
    return Object.entries(this.openings.lines).filter(([, l]) => l.st === 3 && l.due <= now).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);
  }

  /** When a known line comes back, in words ("tomorrow"), or ''. */
  lineComesBack(id, now = Date.now()) {
    const l = this.line(id);
    if (l.st !== 3) return '';
    const days = Math.round((dayFrom(l.due, 0) - dayFrom(now, 0)) / DAY);
    return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  }

  /** Changes the list of openings being learned, or the game rating. */
  setOpenings(change, now = Date.now()) {
    Object.assign(this.openings, change, { at: now });
    this.save();
  }

  // ---------- Endgames ----------

  get endgames() {
    return (this.d.endgames ||= {});
  }

  /** How far an endgame has been learned: { st, step, due, n, at }. */
  endgame(id) {
    return this.endgames[id] || { st: 0, step: 0, due: 0, n: 0, at: 0 };
  }

  /** An endgame has been watched (1) or practiced (2). */
  endgameSeen(id, st, now = Date.now()) {
    const e = (this.endgames[id] ||= this.endgame(id));
    e.st = Math.max(e.st, st);
    e.at = now;
    if (st > 1) this.countDay(now);
    else this.save();
  }

  /** A test was taken. Passed, the endgame is known and comes back after 1, 3, 7 and 21 days. Failed, a known one comes back tomorrow. */
  endgameTested(id, passed, now = Date.now()) {
    const e = (this.endgames[id] ||= this.endgame(id));
    if (passed) {
      e.step = e.st === 3 ? Math.min(BACK_AFTER.length - 1, e.step + 1) : 0;
      e.st = 3;
    } else {
      e.step = 0;
      e.st = Math.max(e.st, 2);
    }
    e.due = startOfDay(dayFrom(now, BACK_AFTER[e.step]));
    e.n += 1;
    e.at = now;
    this.countDay(now);
  }

  /** Ids of the known endgames that are due to be tested again, longest overdue first. */
  endgamesDue(now = Date.now()) {
    return Object.entries(this.endgames).filter(([, e]) => e.st === 3 && e.due <= now).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);
  }

  /** When a known endgame comes back, in words ("tomorrow"), or ''. */
  endgameComesBack(id, now = Date.now()) {
    const e = this.endgame(id);
    if (e.st !== 3) return '';
    const days = Math.round((dayFrom(e.due, 0) - dayFrom(now, 0)) / DAY);
    return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  }

  // ---------- Days ----------

  /** Marks today as practiced. */
  countDay(now = Date.now()) {
    const key = dayKey(now);
    this.d.days[key] = (this.d.days[key] || 0) + 1;
    const keys = Object.keys(this.d.days).sort();
    for (const k of keys.slice(0, -LIMITS.days)) delete this.d.days[k];
    this.save();
  }

  /** Days practiced in a row. Two skipped days a week (Monday to Sunday) are rest days and don't break it. */
  streak(now = Date.now()) {
    const { days } = this.d;
    let count = 0, week = null, rested = 0;
    for (let i = 0; i > -LIMITS.days; i--) {
      const t = dayFrom(now, i);
      const monday = dayKey(mondayOf(t));
      if (monday !== week) { week = monday; rested = 0; }
      if (days[dayKey(t)]) count += 1;
      else if (i < 0 && ++rested > REST_DAYS) break;
    }
    return count;
  }

  /** This week for the calendar row: [{ label, state: 'done' | 'rest' | 'missed' | 'today' | 'ahead' }]. */
  week(now = Date.now()) {
    let rested = 0;
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => {
      const key = dayKey(dayFrom(mondayOf(now), i));
      const today = dayKey(now);
      const state = this.d.days[key] ? 'done' : key === today ? 'today' : key > today ? 'ahead' : ++rested > REST_DAYS ? 'missed' : 'rest';
      return { label, state };
    });
  }

  // ---------- Ratings over time ----------

  /** Remembers today's ratings, for the charts on the Progress page. ratings: { puzzle: 1450, blitz: 480, … }, without the ones that aren't known. */
  noteRatings(ratings, now = Date.now()) {
    const trend = (this.d.trend ||= {});
    const key = dayKey(now);
    const known = Object.entries(ratings).filter(([, v]) => Number.isFinite(v));
    if (!known.length || known.every(([k, v]) => trend[key]?.[k] === v)) return;
    trend[key] = { ...trend[key], ...Object.fromEntries(known), at: now };
    for (const k of Object.keys(trend).sort().slice(0, -LIMITS.days)) delete trend[k];
    this.save();
  }

  // ---------- Weak spots ----------

  /**
   * What costs the most, worst first: misses in the player's own games weigh by
   * what they cost, misses in puzzles and drills count a little, and right
   * answers since then take some of it away.
   * [{ id, score, games: misses in games, puzzles: misses in practice, example }]
   */
  weakSpots(now = Date.now()) {
    const by = new Map();
    for (const e of this.d.log) {
      if (now - e.at > RECENT || !skill(e.s)) continue;
      if (!by.has(e.s)) by.set(e.s, { id: e.s, score: 0, games: 0, puzzles: 0, example: null });
      const w = by.get(e.s);
      if (e.src === 'game') {
        w.games += 1;
        w.score += 1 + Math.min(9, e.cost) / 3;
        w.example = e;
      } else if (e.ok) {
        w.score = Math.max(0, w.score - 0.35);
      } else {
        w.puzzles += 1;
        w.score += 0.7;
      }
    }
    return [...by.values()].filter((w) => w.score >= 0.7).sort((a, b) => b.score - a.score);
  }

  /** The skills to practice next: weak spots, then fading ones, then a sensible first few. */
  focus(count, kinds = ['puzzle'], now = Date.now()) {
    const fading = SKILLS.filter((s) => this.fading(s.id, now)).map((s) => s.id);
    const rest = [...FIRST].sort((a, b) => this.level(a) - this.level(b));
    return [...new Set([...this.weakSpots(now).map((w) => w.id), ...fading, ...rest])]
      .filter((id) => kinds.includes(skill(id).kind)).slice(0, count);
  }

  /** The skill to suggest on My sky: something fading, or the next one to grow in the weakest group. */
  suggestion(now = Date.now()) {
    const fading = SKILLS.filter((s) => this.fading(s.id, now)).sort((a, b) => this.level(b.id) - this.level(a.id))[0];
    if (fading) return { id: fading.id, fading: this.fading(fading.id, now) };
    const weak = this.weakSpots(now).find((w) => this.level(w.id) < LEVEL_MAX);
    if (weak) return { id: weak.id, weak: true };
    const sum = (g) => g.skills.reduce((n, s) => n + this.level(s.id), 0) / g.skills.length;
    const group = [...GROUPS].sort((a, b) => sum(a) - sum(b))[0];
    return { id: (group.skills.find((s) => this.level(s.id) < LEVEL_MAX) || group.skills[0]).id };
  }

  // ---------- Squares ----------

  squareBox(sq) { return this.d.squares[sq]?.b || 0; }

  /** Counts an answer about a square. Returns the skills that reached a new level: [{ id, level }]. */
  answerSquare(sq, ok, now = Date.now()) {
    const groups = Object.keys(SQUARE_GROUPS).filter((id) => SQUARE_GROUPS[id].includes(sq));
    const was = groups.map((id) => this.level(id));
    this.d.squares[sq] = { b: ok ? Math.min(4, this.squareBox(sq) + 1) : Math.max(0, this.squareBox(sq) - 2), at: now };
    this.save();
    return groups.map((id, i) => ({ id, level: this.level(id), was: was[i] })).filter((g) => g.level > g.was);
  }

  /** The first group with squares left to learn. */
  squareGroup() {
    return Object.keys(SQUARE_GROUPS).find((id) => this.level(id) < LEVEL_MAX) || 'all64';
  }

  /** The squares that need the most work in a group. */
  weakSquares(id, count) {
    const seen = SQUARE_GROUPS[id].filter((sq) => this.d.squares[sq]);
    return seen.filter((sq) => this.squareBox(sq) < 2).sort((a, b) => this.squareBox(a) - this.squareBox(b)).slice(0, count);
  }

  // ---------- Games ----------

  /** Saves what the engine found in a finished game, replacing an earlier look at the same game. */
  gameDone(game, puzzles, misses, now = Date.now()) {
    this.forgetGame(game.id);
    const { played, ...rest } = game;
    this.d.games[game.id] = { ...rest, at: played || now };
    for (const p of puzzles) this.d.back[p.id] = { p, step: 0, due: now, at: now, src: 'game' };
    for (const m of misses) this.d.log.push({ id: newId(), src: 'game', ok: false, at: now, game: game.id, ...m });
    this.save();
  }

  /** A game went on after it had ended (a take-back): what was found no longer counts. */
  forgetGame(id) {
    const { d } = this;
    if (!d.games[id]) return;
    delete d.games[id];
    d.log = d.log.filter((e) => e.game !== id);
    for (const key of Object.keys(d.back)) if (d.back[key].p?.own?.game === id) d.back[key] = { done: true, gone: true, at: Date.now() };
  }

  // ---------- Tactics landed in games ----------

  /** How often each tactic has been landed in games: { fork: 3, … }. */
  landedCounts() {
    const out = {};
    for (const g of Object.values(this.d.landed || {})) for (const [id, n] of Object.entries(g.t || {})) out[id] = (out[id] || 0) + n;
    return out;
  }

  /** One row per skill that can be earned in games: [{ id, name, n, goal, earned: when, or 0 }]. */
  landed() {
    const counts = this.landedCounts();
    return LANDABLE.map((id) => ({ id, name: skill(id).name, n: counts[id] || 0, goal: LAND_GOAL, earned: this.d.earned?.[id] || 0 }));
  }

  /**
   * Saves the tactics landed in one reviewed game, replacing an earlier review of the same game, so nothing counts twice.
   * counts: { fork: 2, … }. Returns the skills this earned: [{ id, name, n }].
   */
  landedIn(gameId, counts, now = Date.now()) {
    const { d } = this;
    d.landed ||= {};
    d.earned ||= {};
    const t = Object.fromEntries(Object.entries(counts).filter(([id, n]) => LANDABLE.includes(id) && n > 0));
    const old = d.landed[gameId];
    if (JSON.stringify(old?.t || {}) === JSON.stringify(t)) return [];
    // An empty entry stays, so the other device learns that the earlier count is gone.
    d.landed[gameId] = { at: now, t };
    const total = this.landedCounts();
    const won = LANDABLE.filter((id) => !d.earned[id] && (total[id] || 0) >= LAND_GOAL).map((id) => ({ id, name: skill(id).name, n: total[id] }));
    for (const w of won) d.earned[w.id] = now;
    this.save();
    // The badges listen for this (js/badges.js).
    for (const w of won) document.dispatchEvent(new CustomEvent('skill-earned', { detail: w }));
    return won;
  }

  // ---------- Badges ----------

  /** The badges that have been earned (js/badges.js): id -> when. */
  get badges() { return (this.d.badges ||= {}); }

  /** Things badges are given for that nothing else here counts: { asked, reviewed, games, wins, friends, upset, keys }. */
  get feats() { return (this.d.feats ||= { keys: [] }); }

  /** Counts one of them. With a `key` (a game's id, say) the same thing is only counted once. */
  feat(name, key = null) {
    const feats = this.feats;
    if (key !== null) {
      const k = `${name}:${key}`;
      if (feats.keys.includes(k)) return;
      feats.keys = [...feats.keys, k].slice(-400);
    }
    feats[name] = (feats[name] || 0) + 1;
    this.save();
  }

  /** Marks badges as earned. */
  award(ids, now = Date.now()) {
    const had = this.d.badges;
    for (const id of ids) this.badges[id] ||= now;
    if (ids.length || !had) this.save();
  }

  // ---------- Account ----------

  start() {
    if (!online.available) return;
    online.onAuth(() => this.sendSoon(500));
    addEventListener('online', () => this.sendSoon(500));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.lastSent = null;  // another device may have saved something
      this.sendSoon(document.hidden ? 0 : 500);
    });
    this.sendSoon(1500);
  }

  sendSoon(ms = 4000) {
    if (!online.available || !online.remembered()) return;
    clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => this.send(), ms);
  }

  /** Swaps with the account: whatever is newer on either side wins, part by part. */
  async send() {
    if (this.sending) return this.sendSoon();
    this.sending = true;
    try {
      const uid = await online.userId();
      if (!uid) return;
      const state = this.getState();
      const sync = (state.learnSync ||= { owner: null, version: 0 });
      if (sync.owner !== uid) {
        // Someone else's account: this device's learning belongs to the last one.
        if (sync.owner) state.learn = structuredClone(FRESH);
        Object.assign(sync, { owner: uid, version: 0 });
      }
      for (let tries = 0; tries < 4; tries++) {
        const sent = JSON.stringify(this.d);
        if (sent === this.lastSent) return;
        const reply = await online.rpc('sync_learning', { base: sync.version, data: JSON.parse(sent) });
        sync.version = reply.version;
        if (reply.saved) {
          this.lastSent = sent;
          this.saveState();
          return;
        }
        state.learn = merge(this.d, reply.data || {});
        this.saveState();
        this.onChange();
      }
    } catch (err) {
      console.warn('Learning not saved to the account yet', err);
    } finally {
      this.sending = false;
    }
  }

  forgetAccount() {
    this.getState().learnSync = { owner: null, version: 0 };
    this.lastSent = null;
    this.saveState();
  }
}

/** Puts two copies together: the newest of each part, and everything that only one has. */
export function merge(a, b) {
  const out = structuredClone({ ...FRESH, ...a });
  for (const key of ['skills', 'back', 'games', 'squares', 'landed']) {
    for (const [id, v] of Object.entries(b[key] || {})) if (!out[key][id] || v.at > out[key][id].at) out[key][id] = v;
  }
  for (const [day, n] of Object.entries(b.days || {})) out.days[day] = Math.max(out.days[day] || 0, n);
  // A day's ratings from both devices, with the later one's numbers where they differ.
  for (const [day, r] of Object.entries(b.trend || {})) {
    const mine = (out.trend ||= {})[day];
    out.trend[day] = !mine ? r : r.at > mine.at ? { ...mine, ...r } : { ...r, ...mine };
  }
  // A skill earned on either device stays earned, from the first time.
  for (const [id, at] of Object.entries(b.earned || {})) out.earned[id] = Math.min(out.earned[id] || at, at);
  // The ladder carries on from the device that played last, and the record is the best of both.
  const best = Math.max(out.ahead?.best || 0, b.ahead?.best || 0);
  if (b.ahead && !(out.ahead?.at >= b.ahead.at)) out.ahead = structuredClone(b.ahead);
  if (out.ahead) out.ahead.best = best;
  // The daily puzzle: the first result of each day. Against the clock: the best score of both.
  for (const [day, v] of Object.entries(b.daily || {})) {
    const mine = (out.daily ||= {})[day];
    if (!mine || v.at < mine.at) out.daily[day] = v;
  }
  for (const [kind, v] of Object.entries(b.speed || {})) {
    const mine = (out.speed ||= {})[kind];
    out.speed[kind] = mine ? { ...(v.at > mine.at ? v : mine), best: Math.max(v.best || 0, mine.best || 0) } : v;
  }
  // Openings: each line from the device that practiced it last, and the list and rating from the one that changed them last.
  if (b.openings) {
    const o = (out.openings ||= structuredClone(FRESH.openings));
    for (const [id, v] of Object.entries(b.openings.lines || {})) if (!o.lines[id] || v.at > o.lines[id].at) o.lines[id] = v;
    if ((b.openings.at || 0) > (o.at || 0)) Object.assign(o, { mine: b.openings.mine || [], rating: b.openings.rating ?? null, at: b.openings.at });
  }
  // A lesson for new players that either device finished is done.
  if (b.basics) (out.basics ||= structuredClone(FRESH.basics)).done = { ...b.basics.done, ...out.basics.done };
  // Endgames: each one from the device that practiced it last.
  for (const [id, v] of Object.entries(b.endgames || {})) if (!(out.endgames ||= {})[id] || v.at > out.endgames[id].at) out.endgames[id] = v;
  // Badges stay earned, from the day the first device earned them. Counts toward them: the higher one.
  if (a.badges || b.badges) {
    out.badges = { ...(out.badges || {}) };
    for (const [id, at] of Object.entries(b.badges || {})) out.badges[id] = Math.min(out.badges[id] || at, at);
  }
  if (b.feats) {
    const mine = (out.feats ||= { keys: [] });
    for (const [k, v] of Object.entries(b.feats)) if (k !== 'keys') mine[k] = Math.max(mine[k] || 0, v);
    mine.keys = [...new Set([...(mine.keys || []), ...(b.feats.keys || [])])].slice(-400);
  }
  // Starlight (js/leagues.js): each day's number only goes up. The level that was last announced: the higher one.
  for (const [day, n] of Object.entries(b.star || {})) (out.star ||= {})[day] = Math.max(out.star[day] || 0, n);
  if (b.xp && !(out.xp?.level >= b.xp.level)) out.xp = structuredClone(b.xp);
  // The league (js/leagues.js) carries on from the device that has seen the latest week.
  if (b.league && !(out.league && (out.league.week > b.league.week || (out.league.week === b.league.week && out.league.at >= b.league.at)))) out.league = structuredClone(b.league);
  const have = new Set(out.log.map((e) => e.id));
  out.log = [...out.log, ...(b.log || []).filter((e) => !have.has(e.id))].sort((x, y) => x.at - y.at);
  return out;
}

/** Drops the oldest entries over the limit. */
function trim(map, limit, age) {
  const keys = Object.keys(map);
  if (keys.length <= limit) return;
  keys.sort((a, b) => age(map[a]) - age(map[b]));
  for (const k of keys.slice(0, keys.length - limit)) delete map[k];
}

const newId = () => Math.random().toString(36).slice(2, 10);
