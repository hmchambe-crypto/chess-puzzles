// The puzzles a player did on Chess.com, as read from their own recording,
// screenshots or pasted text of the "Recent Puzzles" list (js/puzzle-shots.js):
// kept on this device, newest first, so their time can be set against the
// site's target time. Chess.com hands this list to nobody but the player,
// so this is the only way it gets here. Nothing is sent anywhere.
//
// One puzzle: { day: noon of that day in ms (or null), rating, got, of: moves right out of how many,
//               target, mine: seconds, change: rating points won or lost }
// and sometimes: check: 'why to look at it', gap: true when puzzles may be missing just above it.

import { dayOf, keyOf, puzzleOf } from './puzzle-shots.js';

const DB = 'knight-sky-site-puzzles';
const STORE = 'lists';
const KEY = 'chesscom';

// ---------- Keeping them ----------

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The puzzle list is open somewhere else'));
  });
}

async function tx(mode, work) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let req;
      t.oncomplete = () => resolve(req?.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('The puzzle list could not be saved'));
      req = work(t.objectStore(STORE));
    });
  } finally { db.close(); }
}

/** The saved puzzles, newest first ([] when there are none or the browser keeps nothing). */
export async function load() {
  if (typeof indexedDB === 'undefined') return [];
  return (await tx('readonly', (s) => s.get(KEY)).catch(() => null))?.puzzles || [];
}

export async function save(puzzles) {
  await tx('readwrite', (s) => (puzzles.length ? s.put({ puzzles, at: Date.now() }, KEY) : s.delete(KEY)));
}

// ---------- Putting lists together ----------

const same = (a, b) => keyOf(a) === keyOf(b);

/**
 * Where list b lies along list a when they share a stretch: the d with a[i + d] being b[i].
 * They must agree on at least three puzzles in a row's worth (or on all of the shorter list), and on most of the overlap.
 */
function overlap(a, b) {
  const ka = a.map(keyOf), kb = b.map(keyOf);
  const first = new Map();
  ka.forEach((k, i) => { first.set(k, [...(first.get(k) || []), i]); });
  // Only offsets that at least one shared puzzle points at are worth counting.
  const tally = new Map();
  kb.forEach((k, i) => { for (const j of first.get(k) || []) tally.set(j - i, (tally.get(j - i) || 0) + 1); });
  let best = null;
  for (const [d, hits] of tally) {
    const from = Math.max(0, -d), to = Math.min(b.length, a.length - d);
    const size = to - from;
    if (hits < Math.min(3, a.length, b.length) || hits < size * 0.6) continue;
    if (!best || hits > best.hits) best = { d, hits };
  }
  return best;
}

/**
 * Adds a stretch of puzzles that followed one another on screen (`fresh`, newest first) to the saved ones.
 * Gives { puzzles, added }. Where the stretch shares puzzles with the saved list it is laid over them, so
 * nothing is counted twice; where it shares none it goes in by its days, marked as possibly missing neighbours.
 */
export function addStretch(saved, fresh) {
  if (!fresh.length) return { puzzles: saved, added: 0 };
  if (!saved.length) return { puzzles: fresh.map((p) => ({ ...p })), added: fresh.length };
  const lap = overlap(saved, fresh);
  if (lap) {
    const { d } = lap;
    const out = [];
    let added = 0;
    for (let i = Math.min(0, d); i < Math.max(saved.length, fresh.length + d); i += 1) {
      const old = saved[i], now = fresh[i - d];
      if (old && now) {
        // Seen twice: the reading that wasn't in doubt stands. A gap above is closed when the new stretch runs through it.
        const keep = old.check && !now.check ? { ...now } : { ...old };
        if (!same(old, now) && !keep.check) keep.check = 'Two readings of this one differ.';
        if (!keep.day) keep.day = now.day || old.day;
        if (old.gap && i - d > 0) delete keep.gap; else if (old.gap) keep.gap = true;
        out.push(keep);
      } else if (now) { out.push({ ...now }); added += 1; } else out.push({ ...old });
    }
    return { puzzles: out, added };
  }
  // Nothing shared. Newer days go on top, older ones below, and the join is marked.
  const top = fresh[0].day, bottom = fresh.at(-1).day;
  let at = saved.findIndex((p) => p.day && bottom && p.day < bottom);
  if (top && saved[0].day && top < saved.at(-1).day) at = saved.length;
  else if (at < 0) at = top && saved.at(-1).day && top <= saved.at(-1).day ? saved.length : 0;
  const out = [...saved.slice(0, at).map((p) => ({ ...p })), ...fresh.map((p, i) => ({ ...p, ...(i === 0 && at > 0 ? { gap: true } : {}) })), ...saved.slice(at).map((p, i) => ({ ...p, ...(i === 0 ? { gap: true } : {}) }))];
  return { puzzles: out, added: fresh.length };
}

/** Adds everything a reading found ({ puzzles, gaps } from js/puzzle-shots.js or parseText). Gives { puzzles, added }. */
export function addReading(saved, { puzzles, gaps = [] }) {
  const cuts = [0, ...gaps.map((g) => g.after + 1), puzzles.length];
  let list = saved, added = 0;
  for (let i = 0; i + 1 < cuts.length; i += 1) {
    const stretch = puzzles.slice(cuts[i], cuts[i + 1]).map(({ agree, seen, ...p }) => { if (!p.check) delete p.check; return p; });
    const r = addStretch(list, stretch);
    list = r.puzzles;
    added += r.added;
  }
  return { puzzles: list, added };
}

// ---------- Pasted text ----------

const ROW = /(?<![\d:/])(\d{3,4})\s+(\d+)\s*\/\s*(\d+)\s+((?:\d+:)?\d+:\d\d)\s*\/\s*((?:\d+:)?\d+:\d\d)\s+([+\-−–]?\d+)(?![\d:/])/g;
const DAY = /[A-Za-z]{3,9}\.?\s+\d{1,2}(?:\s*,\s*\d{4})?/g;

/**
 * Reads the list from text copied off the page: every "rating  moves  target / time  change" it finds,
 * under the last day written before it. Gives { puzzles, gaps: [] }.
 */
export function parseText(text, now = Date.now()) {
  const clean = String(text || '').replace(/[−–]/g, '-').slice(0, 2e6);
  const days = [...clean.matchAll(DAY)].map((m) => ({ at: m.index, day: dayOf(m[0], now) })).filter((d) => d.day);
  const puzzles = [];
  for (const m of clean.matchAll(ROW)) {
    const p = puzzleOf([m[1], `${m[2]}/${m[3]}`, `${m[4]}/${m[5]}`, m[6]]);
    if (!p) continue;
    const day = days.filter((d) => d.at < m.index).at(-1)?.day ?? null;
    puzzles.push({ ...p, day });
  }
  return { puzzles, gaps: [] };
}

// ---------- What the numbers say ----------

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/** m:ss (or h:mm:ss) for seconds. */
export function clock(sec) {
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

const LONG = 3600;   // Chess.com stops the clock at an hour: a puzzle left open, not an hour of thought

function sumUp(list) {
  const timed = list.filter((p) => p.mine < LONG);
  const solved = list.filter((p) => p.got === p.of);
  return {
    count: list.length,
    solved: solved.length,
    // Typical times: the middle one, so a puzzle left open over lunch doesn't move it.
    mine: median(timed.map((p) => p.mine)),
    target: median(timed.map((p) => p.target)),
    inTime: timed.filter((p) => p.mine <= p.target).length,
    solvedInTime: solved.filter((p) => p.mine <= p.target).length,
    // How many times the target the player takes, typically.
    pace: median(timed.filter((p) => p.target > 0).map((p) => p.mine / p.target)),
    rating: list.length ? Math.round(list.reduce((sum, p) => sum + p.rating, 0) / list.length) : null,
    change: list.reduce((sum, p) => sum + p.change, 0),
  };
}

/**
 * The saved puzzles in numbers:
 *   { all: sums, solved: sums of the solved ones, missed: sums of the others, bands: [{ from, to, ...sums }] by puzzle rating,
 *     first, last: days, gaps: places where puzzles may be missing, check: how many are in doubt }
 * where sums = { count, solved, mine, target (typical seconds), inTime, solvedInTime, pace, rating, change }.
 */
export function stats(puzzles) {
  const days = puzzles.map((p) => p.day).filter(Boolean);
  const bands = new Map();
  for (const p of puzzles) {
    const from = Math.floor(p.rating / 100) * 100;
    bands.set(from, [...(bands.get(from) || []), p]);
  }
  return {
    all: sumUp(puzzles),
    solved: sumUp(puzzles.filter((p) => p.got === p.of)),
    missed: sumUp(puzzles.filter((p) => p.got !== p.of)),
    bands: [...bands].sort((a, b) => a[0] - b[0]).map(([from, list]) => ({ from, to: from + 99, ...sumUp(list) })),
    first: days.length ? Math.min(...days) : null,
    last: days.length ? Math.max(...days) : null,
    gaps: puzzles.filter((p, i) => p.gap && i > 0).length,
    check: puzzles.filter((p) => p.check).length,
  };
}
