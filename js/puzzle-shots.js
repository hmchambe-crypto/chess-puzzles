// Turns a screen recording or screenshots of Chess.com's "Recent Puzzles" list
// (the phone app, scrolled through) into a list of puzzles: rating, moves right
// out of how many, the target time, your time, the rating change and the day.
//
// How: frames are taken from the recording a few times a second. In each, the
// lines of numbers are found and read by the shape of their digits
// (js/shot-digits.js). What each shape means is learned from the recording
// itself: the general text reader (js/ocr.js) reads the ratings in a few
// frames, which it's good at, and the slashes, colons and signs are known
// from where they stand in a row. Frames are joined by the rows they share,
// so every puzzle is counted once however often it was on screen, and each
// number is the one most frames agree on. Where two frames in a row share
// nothing, the scrolling was too fast: that's reported as a gap, not guessed.
// It all happens on this device, and nothing of the recording is kept.

import { inkOf, linesOf, learn } from './shot-digits.js';

const DIGITS = '0123456789';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NEED = 3;            // examples of every digit wanted before reading starts
const LEARN_FRAMES = 14;   // at most this many frames are looked at to learn the digits
const STEP = 1 / 8;        // seconds between frames to begin with
const FINEST = 1 / 50;     // and the closest two frames are ever taken
const DATE_TRIES = 3;

const UNSURE = 0.1;        // a digit this close to looking like another one counts for half

// What the four cells of a row can be made of: d is a digit, s a sign (see learn() in js/shot-digits.js).
const PATTERNS = [
  ['ddd', 'dddd'],
  ['d/d', 'd/dd', 'dd/dd'],
  ['d:dd/d:dd', 'dd:dd/d:dd', 'd:dd/dd:dd', 'dd:dd/dd:dd', 'd:dd:dd/d:dd', 'd:dd/d:dd:dd', 'd:dd:dd/d:dd:dd'],
  ['d', 'sd', 'dd', 'sdd', 'ddd', 'sddd'],
];

/** Thrown out of a reading that was stopped (see ShotReader.stop). */
export class Stopped extends Error {}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A row of four cells, by how many shapes each has: rating, moves, target / time, change. */
function looksLikeRow(line) {
  const c = line.cells;
  if (c.length !== 4) return false;
  const n = c.map((cell) => cell.glyphs.length);
  return n[0] >= 3 && n[0] <= 4 && n[1] >= 3 && n[1] <= 5 && n[2] >= 9 && n[2] <= 13 && n[3] >= 1 && n[3] <= 4;
}

const seconds = (h, m, s) => (h ? Number(h) * 3600 : 0) + Number(m) * 60 + Number(s);

/** The puzzle in a row's four strings, or null when they don't make one. */
export function puzzleOf([rating, moves, time, change], tint = '') {
  const m = /^(\d+)\/(\d+)$/.exec(moves || '');
  const t = /^(?:(\d+):)?(\d+):(\d\d)\/(?:(\d+):)?(\d+):(\d\d)$/.exec(time || '');
  const c = /^[+-]?(\d+)$/.exec(change || '');
  if (!/^\d{3,4}$/.test(rating || '') || !m || !t || !c) return null;
  const got = Number(m[1]), of = Number(m[2]);
  if (!of || got > of) return null;
  // The colour says gain or loss more surely than a thin minus sign.
  const sign = tint === 'red' ? -1 : tint === 'green' ? 1 : change[0] === '-' ? -1 : 1;
  return { rating: Number(rating), got, of, target: seconds(t[1], t[2], t[3]), mine: seconds(t[4], t[5], t[6]), change: sign * Number(c[1]) };
}

export const keyOf = (p) => `${p.rating} ${p.got}/${p.of} ${p.target}/${p.mine} ${p.change}`;

/** "DEC 28, 2026" and the like, as the middle of that day in local time (ms), or null. */
export function dayOf(text, now = Date.now()) {
  const m = /([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2})(?:\s*[,.]?\s*(\d{4}))?/.exec(text || '');
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  const day = Number(m[2]);
  if (month < 0 || day < 1 || day > 31) return null;
  let year = m[3] ? Number(m[3]) : new Date(now).getFullYear();
  if (year < 2007 || year > new Date(now).getFullYear() + 1) return null;
  let at = new Date(year, month, day, 12).getTime();
  // A day with no year that would lie ahead was last year.
  if (!m[3] && at > now + 864e5) at = new Date(year -= 1, month, day, 12).getTime();
  return at;
}

/**
 * Reads puzzles out of frames.
 *   grab(t): resolves to { image: something drawable, rgba, width, height } for the frame at t seconds
 *            (for pictures, t is the picture's number), or null when there is none
 *   reader:  from openReader() in js/ocr.js
 */
export class ShotReader {
  constructor({ grab, reader, onProgress }) {
    Object.assign(this, { grab, reader, onProgress });
    this.size = 0;         // the height of a digit, in the frames' pixels
    this.model = null;
    this.list = [];        // every puzzle found, top of the list first: { votes, seen, day, dayTries, gap }
    this.prev = null;      // the last frame that was placed: { items: [index into list or -1] }
    this.gaps = 0;
    this.frames = 0;
  }

  /** Ends the reading at the next frame: the read… call then throws Stopped. */
  stop() { this.stopped = true; }

  async frameAt(t) {
    if (this.stopped) throw new Stopped();
    const shot = await this.grab(t);
    if (!shot) return null;
    const frame = inkOf(shot.rgba, shot.width, shot.height);
    const { lines, size } = linesOf(frame, { size: this.size });
    return { t, image: shot.image, lines, size, width: shot.width };
  }

  // ---------- Learning the digits ----------

  /** times: moments (or picture numbers) spread over the whole thing. False when the digits couldn't be learned. */
  async learnFrom(times) {
    const samples = [];
    const have = () => Object.fromEntries([...DIGITS].map((d) => [d, samples.filter((s) => s.ch === d).length]));
    const enough = () => Object.values(have()).every((n) => n >= NEED);
    const sizes = [];
    const frames = [];
    for (const t of times.slice(0, LEARN_FRAMES)) {
      const f = await this.frameAt(t);
      if (!f) continue;
      const rows = f.lines.filter(looksLikeRow);
      if (rows.length < 2) continue;
      sizes.push(f.size);
      frames.push(f);
      // Once every digit has been named, later frames are only kept to learn each column's look from (below).
      if (enough() && frames.length > 2) continue;
      for (const line of rows) {
        const [rating, moves, time, change] = line.cells;
        // Known from where they stand.
        if (moves.glyphs.length === 3) samples.push({ ch: '/', ...moves.glyphs[1] });
        if (time.glyphs.length === 9) for (const [i, ch] of [[1, ':'], [4, '/'], [6, ':']]) samples.push({ ch, ...time.glyphs[i] });
        if (change.glyphs.length >= 2 && change.tint) samples.push({ ch: change.tint === 'green' ? '+' : '-', ...change.glyphs[0] });
        // The rating is read by the general reader, which does well with a plain four-digit number.
        const text = await this.readCell(f, line, rating, DIGITS);
        if (text.length === rating.glyphs.length) [...text].forEach((ch, i) => samples.push({ ch, ...rating.glyphs[i] }));
        // The points are often in smaller, coloured print, so their digits are learned from the points themselves.
        if (change.tint && change.glyphs.length >= 2 && change.glyphs.length <= 3) {
          const points = await this.readCell(f, line, change, `${DIGITS}+-`);
          if (points.length === change.glyphs.length && /^[+-]\d+$/.test(points)) [...points.slice(1)].forEach((ch, i) => samples.push({ ch, style: change.tint, ...change.glyphs[i + 1] }));
        }
      }
      this.onProgress?.({ stage: 'learn', done: frames.length, total: Math.min(times.length, LEARN_FRAMES) });
    }
    if (!frames.length) return false;
    // Digits the ratings never showed are looked for in the other columns.
    if (!enough()) {
      const missing = new Set(Object.entries(have()).filter(([, n]) => n < NEED).map(([d]) => d));
      for (const f of frames) {
        // The frame is fetched again: the drawing it came from has been used for others since.
        f.image = (await this.grab(f.t))?.image;
        if (!f.image) continue;
        for (const line of f.lines.filter(looksLikeRow)) {
          for (const cell of line.cells.slice(1)) {
            const text = (await this.readCell(f, line, cell, `${DIGITS}/:+-`)).replace(/\s/g, '');
            if (text.length !== cell.glyphs.length) continue;
            [...text].forEach((ch, i) => { if (missing.has(ch)) samples.push({ ch, ...cell.glyphs[i] }); });
          }
        }
        if (enough()) break;
      }
    }
    this.size = sizes.sort((a, b) => a - b)[sizes.length >> 1];
    this.model = learn(samples);
    // The digits look a little different from column to column (grey, bold, red, green). Rows the first
    // model reads clearly show how, so each column's own look is learned from them.
    const styled = [];
    for (const f of frames) {
      for (const line of f.lines.filter(looksLikeRow)) {
        line.cells.forEach((cell, i) => {
          const read = this.model.readAs(cell.glyphs, PATTERNS[i]);
          if (!read || read.sure < 0.3) return;
          const slash = read.text.indexOf('/');
          [...read.text].forEach((ch, k) => {
            const style = i === 2 ? (k < slash ? 'target' : 'mine') : i === 3 ? cell.tint || 'change' : i === 1 ? 'moves' : 'rating';
            styled.push({ ch, style, ...cell.glyphs[k] });
          });
        });
      }
    }
    this.model = learn([...samples, ...styled]);
    return true;
  }

  async readCell(f, line, cell, only) {
    const pad = Math.round(f.size * 0.6);
    const crop = { x: Math.max(0, cell.x0 - pad), y: Math.max(0, line.y0 - pad), w: cell.x1 - cell.x0 + 1 + pad * 2, h: line.y1 - line.y0 + 1 + pad * 2 };
    const { words } = await this.reader.read(f.image, { crop, only, psm: '7', zoom: Math.min(8, Math.max(2, 48 / f.size)) });
    return words.filter((w) => w.conf >= 60).map((w) => w.text).join('');
  }

  // ---------- Reading a frame ----------

  /** The frame as runs of rows, longest first: [[{ puzzle or null, key, unsure, line, head: the heading line right above, if any }]]. */
  itemsOf(f) {
    const rows = [];
    let head = null;
    for (const line of f.lines) {
      // A line of several cells that isn't a row is a row that came out wrong (half hidden, say); a heading is one run of words.
      if (!looksLikeRow(line) && line.cells.length < 3) { head = line; continue; }
      const cells = looksLikeRow(line) ? line.cells.map((cell, i) => this.model.readAs(cell.glyphs, PATTERNS[i])) : [null];
      const unsure = cells.some((c) => c && c.sure < UNSURE);
      const puzzle = cells.every(Boolean) ? puzzleOf(cells.map((c) => c.text), line.cells[3].tint) : null;
      rows.push({ puzzle, key: puzzle ? keyOf(puzzle) : null, unsure, line, head, top: !rows.length });
      head = null;
    }
    // Rows that follow one another at the usual step (or across a heading) make a run. A bigger step with no
    // heading seen may hide a row or a heading, so what comes after it is a run of its own, placed by itself.
    const steps = rows.slice(1).map((r, i) => r.line.y0 - rows[i].line.y0).sort((x, y) => x - y);
    const pitch = steps[steps.length >> 1] || 0;
    const runs = [[]];
    rows.forEach((r, i) => {
      if (i && pitch && !r.head && Math.abs(r.line.y0 - rows[i - 1].line.y0 - pitch) > pitch * 0.3) runs.push([]);
      runs.at(-1).push(r);
    });
    // Lines above the first row that reads and below the last (the page's own headings, a row half off the screen) aren't rows.
    for (const run of runs) {
      while (run.length && !run[0].key) run.shift();
      while (run.length && !run.at(-1).key) run.pop();
    }
    return runs.filter((run) => run.length).sort((x, y) => y.length - x.length);
  }

  /** Where the frame's rows sit in the list: the index of its first row, or null when nothing fits. */
  place(items) {
    const { list, prev } = this;
    const score = (start) => {
      let same = 0, differ = 0;
      items.forEach((it, i) => {
        const entry = list[start + i];
        if (!it?.key || !entry) return;
        if (entry.votes.has(it.key)) same += 1; else differ += 1;
      });
      return { same, differ };
    };
    let best = null;
    const consider = (start, need) => {
      const s = score(start);
      if (s.same >= need && s.same > s.differ && (!best || s.same - s.differ > best.same - best.differ)) best = { start, ...s };
    };
    // Near where the last frame was first: two shared rows are enough there.
    if (prev) for (let start = prev.start - items.length; start <= prev.start + prev.count; start += 1) consider(start, 2);
    if (!best) for (let start = -items.length + 3; start <= list.length - 3; start += 1) consider(start, 3);
    return best ? best.start : null;
  }

  /** Adds a frame's rows at `start`, growing the list at either end. */
  put(f, items, start) {
    const { list } = this;
    if (start < 0) {
      list.unshift(...Array.from({ length: -start }, () => ({ votes: new Map(), seen: 0, unsure: 0 })));
      if (this.prev) this.prev.start -= start;
      if (this.main) this.main.start -= start;
      start = 0;
    }
    items.forEach((it, i) => {
      const entry = (list[start + i] ||= { votes: new Map(), seen: 0, unsure: 0 });
      if (!it) return;
      entry.seen += 1;
      if (it.key) entry.votes.set(it.key, { n: (entry.votes.get(it.key)?.n || 0) + (it.unsure ? 0.5 : 1), puzzle: it.puzzle });
      else entry.unsure += 1;
    });
    this.prev = { start, count: items.length };
    return start;
  }

  /** Takes in a frame. Resolves to true when it was placed (or had nothing to place), false when it shares nothing with what's known. */
  async take(f, { force = false } = {}) {
    const runs = this.itemsOf(f);
    if (!runs.length) return true;
    let placed = false;
    this.main = null;
    for (const items of runs) {
      let start = this.list.length ? this.place(items) : 0;
      if (start === null) {
        // Only the longest run may start a new stretch, and only when there's no way round it.
        if (placed || !force || items !== runs[0]) continue;
        // Too fast to follow: what comes now goes after a gap.
        this.gaps += 1;
        start = this.put(f, items, this.list.length);
        this.list[start].gap = true;
      } else start = this.put(f, items, start);
      if (!placed) this.main = { ...this.prev };
      placed = true;
      await this.readDays(f, items, start);
    }
    // The next frame is looked for near the longest run of this one.
    if (placed) { this.frames += 1; this.prev = this.main; }
    return placed;
  }

  // ---------- Days ----------

  /** Reads the day headings in a frame that haven't been read yet. */
  async readDays(f, items, start) {
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it?.head) continue;
      const entry = this.list[start + i];
      if (entry.day || (entry.dayTries || 0) >= DATE_TRIES) continue;
      // The heading stuck to the top of the screen belongs to whichever row is first just now: it's only
      // needed where nothing above says the day (the very top, and after a gap).
      const above = this.list[start + i - 1];
      if (it.top && above && !entry.gap && this.dayAbove(start + i - 1) && entry.stuck !== false) { entry.stuck = true; continue; }
      if (!it.top) entry.stuck = false;
      const line = it.head;
      const pad = Math.round(f.size * 0.7);
      const x0 = Math.max(0, line.cells[0].x0 - pad), x1 = Math.min(f.width, line.cells.at(-1).x1 + pad);
      const { words } = await this.reader.read(f.image, { crop: { x: x0, y: Math.max(0, line.y0 - pad), w: x1 - x0, h: line.y1 - line.y0 + 1 + pad * 2 }, psm: '7', zoom: Math.min(8, Math.max(2, 40 / f.size)) });
      const day = dayOf(words.map((w) => w.text).join(' '));
      entry.dayTries = (entry.dayTries || 0) + 1;
      if (day) { entry.day = day; entry.stuckDay = it.top; }
    }
  }

  dayAbove(index) {
    for (let i = index; i >= 0; i -= 1) {
      if (this.list[i].day) return this.list[i].day;
      if (this.list[i].gap) return null;
    }
    return null;
  }

  // ---------- A whole recording, or pictures ----------

  /** Goes through a recording of `length` seconds. */
  async readRecording(length) {
    const spread = Array.from({ length: LEARN_FRAMES }, (_, i) => ((i * 5 + 2) % LEARN_FRAMES + 0.5) * (length / LEARN_FRAMES));
    if (!await this.learnFrom(spread)) return this.result();
    let step = STEP;
    let last = null;      // the last frame placed
    let lastSig = '';
    const visit = async (t, since) => {
      const f = await this.frameAt(t);
      if (!f) return;
      const sig = f.lines.map((l) => `${l.y0}:${l.cells.length}`).join(' ');
      if (sig === lastSig) return;        // nothing moved
      const before = this.prev && { ...this.prev };
      if (await this.take(f)) {
        // Scrolling slowly? Then frames can be further apart, and the other way round.
        if (before && this.prev) {
          const moved = Math.abs(this.prev.start - before.start);
          step = moved <= 2 ? Math.min(STEP * 2, step * 1.5) : moved >= 6 ? Math.max(STEP / 3, step / 1.5) : step;
        }
        lastSig = sig;
        last = t;
        return;
      }
      // Shares nothing with the frame before: look at the moments in between.
      if (t - since > FINEST) {
        const mid = (since + t) / 2;
        await visit(mid, since);
        await visit(t, mid);
      } else { await this.take(f, { force: true }); lastSig = sig; last = t; }
    };
    for (let t = 0; t < length; t += step) {
      await visit(t, last ?? 0);
      this.onProgress?.({ stage: 'read', done: Math.min(t, length), total: length, found: this.list.length });
    }
    await visit(Math.max(0, length - 0.05), last ?? 0);
    return this.result();
  }

  /** Goes through `n` pictures, in the order given. */
  async readPictures(n) {
    const all = Array.from({ length: n }, (_, i) => i);
    if (!await this.learnFrom(all)) return this.result();
    for (const i of all) {
      const f = await this.frameAt(i);
      if (f) await this.take(f, { force: true });
      this.onProgress?.({ stage: 'read', done: i + 1, total: n, found: this.list.length });
    }
    return this.result();
  }

  /**
   * What was found:
   *   { puzzles: [{ rating, got, of, target, mine, change, day (ms, or null), check: why it should be looked at, or '' }],
   *     gaps: [{ after: index into puzzles of the last one before the gap, from: day before, to: day after }],
   *     unread: rows that were seen but couldn't be made out, learned: false when no puzzle list was found at all }
   */
  result() {
    const puzzles = [];
    const gaps = [];
    const holes = [];
    let unread = 0;
    let day = null;
    // A day read off the heading stuck to the top of the screen also holds for the rows just above that
    // had no day yet: they were under the same heading.
    this.list.forEach((entry, i) => {
      if (!entry.day || !entry.stuckDay) return;
      for (let k = i - 1; k >= 0 && !this.list[k].day && !this.list[k + 1].gap; k -= 1) this.list[k].day = entry.day;
    });
    for (const entry of this.list) {
      if (entry.gap) { gaps.push({ after: puzzles.length - 1, from: day, to: null }); day = null; }
      if (entry.day) day = entry.day;
      const ranked = [...entry.votes.values()].sort((a, b) => b.n - a.n);
      if (!ranked.length) { if (entry.seen) { unread += 1; holes.push({ after: puzzles.length - 1, seen: entry.seen }); } continue; }
      const total = ranked.reduce((sum, v) => sum + v.n, 0);
      const { puzzle } = ranked[0];
      let check = '';
      if (ranked[0].n / total < 0.6) check = 'The frames didn’t agree on this one.';
      else if (total < 1) check = 'A digit wasn’t clear.';
      else if ((puzzle.got === puzzle.of) !== (puzzle.change > 0) && puzzle.change !== 0) check = 'Solved and rating change don’t fit together.';
      // Other readings of the same row that differ only in the points, for the check below.
      const others = ranked.slice(1).map((v) => v.puzzle).filter((q) => keyOf({ ...q, change: puzzle.change }) === keyOf(puzzle));
      puzzles.push({ ...puzzle, day, check, agree: ranked[0].n / total, seen: entry.seen, others });
    }
    fitPoints(puzzles);
    for (const p of puzzles) delete p.others;
    // The day after a gap is the first one read below it.
    for (const gap of gaps) gap.to = puzzles[gap.after + 1]?.day ?? null;
    return { puzzles, gaps, holes, unread, learned: Boolean(this.model), frames: this.frames };
  }
}

const OFF = 3.5;   // points further than this from what the puzzle's rating suggests don't fit

/**
 * The points won or lost follow the puzzle's rating: a harder puzzle gives more for solving it and costs less
 * for missing it, in a near straight line while the player's own rating stays about where it is. So a
 * reading that sits well off that line is probably a misread digit. Where another reading of the same row
 * fits, it is taken; otherwise the row is marked to look at. Needs a fair number of rows to say anything.
 */
export function fitPoints(puzzles) {
  for (const sign of [1, -1]) {
    const rows = puzzles.filter((p) => Math.sign(p.change) === sign);
    if (rows.length < 12) continue;
    let fit = rows, line = null;
    // Fitted twice: the second time without the rows that were far off the first time.
    for (let round = 0; round < 2; round += 1) {
      const n = fit.length;
      const mx = fit.reduce((a, p) => a + p.rating, 0) / n, my = fit.reduce((a, p) => a + p.change, 0) / n;
      const sxx = fit.reduce((a, p) => a + (p.rating - mx) ** 2, 0);
      const slope = sxx ? fit.reduce((a, p) => a + (p.rating - mx) * (p.change - my), 0) / sxx : 0;
      line = (rating) => my + slope * (rating - mx);
      fit = rows.filter((p) => Math.abs(p.change - line(p.rating)) <= OFF);
      if (fit.length < 8) return;
    }
    for (const p of rows) {
      if (Math.abs(p.change - line(p.rating)) <= OFF) continue;
      const better = (p.others || []).find((q) => Math.sign(q.change) === sign && Math.abs(q.change - line(p.rating)) <= OFF);
      if (better) p.change = better.change;
      else if (!p.check) p.check = 'The points don’t fit the puzzle’s rating.';
    }
  }
}

/** One line about what was found, for the player. */
export function summaryOf({ puzzles, gaps, unread }) {
  const check = puzzles.filter((p) => p.check).length;
  return [count(puzzles.length, 'puzzle'), gaps.length ? `${count(gaps.length, 'gap')} where the scrolling was too fast` : '',
    unread ? `${count(unread, 'row')} that couldn’t be read` : '', check ? `${check} to look at` : ''].filter(Boolean).join(', ');
}
