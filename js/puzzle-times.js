// How long puzzles take: the clock that times a puzzle in this app, and the
// cards on the Progress page that show the times. Two sources, kept apart:
//  - puzzles done here, timed from "Your turn" to the first result and shown by skill
//    (the time is in the learning log, as `t` seconds: see puzzleDone in js/learn.js);
//  - puzzles done on Chess.com, brought over by the player (js/site-puzzles.js),
//    which come with the site's target time, so they show time against target.
// Nothing here changes a rating, a level or a streak. It only counts.

import { skill } from './skills.js';
import { clock } from './site-puzzles.js';

const DAY = 864e5;
const LONG = 3600;        // an hour or more is a puzzle left open, not thought
const WEEKS = 10;         // weeks shown at most
const ENOUGH = 3;         // puzzles before a week or a skill says anything

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);
const times = (v) => `${v.toFixed(1)}×`;

// ---------- Timing a puzzle here ----------

/**
 * Counts the seconds a puzzle is being thought about. Time with the app out of sight
 * (another tab, the phone locked) isn't counted.
 */
export class ThinkClock {
  constructor() {
    this.ms = 0;
    this.since = null;     // when the running stretch began, or null while stopped or out of sight
    this.on = false;
    document.addEventListener('visibilitychange', () => {
      if (!this.on) return;
      if (document.hidden) this.pause(); else this.since = performance.now();
    });
  }

  pause() {
    if (this.since !== null) this.ms += performance.now() - this.since;
    this.since = null;
  }

  start() {
    this.ms = 0;
    this.on = true;
    this.since = document.hidden ? null : performance.now();
  }

  /** The seconds since start(), at least 1; null when it wasn't running. Stops the clock. */
  stop() {
    if (!this.on) return null;
    this.pause();
    this.on = false;
    return Math.min(LONG, Math.max(1, Math.round(this.ms / 1000)));
  }
}

// ---------- The numbers ----------

/** Monday of the week a moment falls in, at local midnight (ms). */
function weekOf(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/**
 * Chess.com puzzles by week, oldest first: [{ start, count, pace, mine, target, inTime }], where pace is the
 * usual (middle) time as a multiple of the target. Weeks with too few puzzles to say anything are left out.
 */
export function weeklyPace(site) {
  const weeks = new Map();
  for (const p of site) {
    if (!p.day || p.mine >= LONG || !p.target) continue;
    const start = weekOf(p.day);
    weeks.set(start, [...(weeks.get(start) || []), p]);
  }
  return [...weeks].filter(([, list]) => list.length >= ENOUGH).sort((a, b) => a[0] - b[0]).slice(-WEEKS).map(([start, list]) => ({
    start, count: list.length, pace: median(list.map((p) => p.mine / p.target)), mine: median(list.map((p) => p.mine)),
    target: median(list.map((p) => p.target)), inTime: list.filter((p) => p.mine <= p.target).length,
  }));
}

/** Chess.com puzzles in four groups: solved or missed, inside the target time or over it. */
export function fourGroups(site) {
  const timed = site.filter((p) => p.mine < LONG && p.target);
  const group = (solved, fast) => timed.filter((p) => (p.got === p.of) === solved && (p.mine <= p.target) === fast).length;
  return { total: timed.length, fastRight: group(true, true), slowRight: group(true, false), fastWrong: group(false, true), slowWrong: group(false, false) };
}

/** What the four groups suggest, in a sentence; '' when there's too little to say. */
export function advice(g) {
  const fast = g.fastRight + g.fastWrong, slow = g.slowRight + g.slowWrong;
  if (fast < 8 || slow < 8) return '';
  const fastOk = pct(g.fastRight, fast), slowOk = pct(g.slowRight, slow);
  if (fastOk - slowOk >= 10) return `Inside the target you solve ${fastOk}%, over it ${slowOk}%. When a puzzle runs long, it's usually one you don't see yet: those are the ones worth going over afterwards.`;
  if (slowOk - fastOk >= 10) return `Over the target you solve ${slowOk}%, inside it ${fastOk}%. Taking your time pays: the quick answers are where the misses are.`;
  return `You solve about as often inside the target (${fastOk}%) as over it (${slowOk}%), so pace isn't what decides it for you.`;
}

/**
 * Puzzles timed in this app, by skill, slowest first:
 *   [{ id, name, count, usual, right: usual time when right (or null), wrong: when not (or null), pct: right first try }]
 * plus the usual time over all of them: { skills, usual, count }.
 */
export function timeBySkill(log) {
  const timed = log.filter((e) => e.src === 'puzzle' && e.t > 0 && e.t < LONG && skill(e.s));
  const by = new Map();
  for (const e of timed) by.set(e.s, [...(by.get(e.s) || []), e]);
  const skills = [...by].filter(([, list]) => list.length >= ENOUGH).map(([id, list]) => ({
    id, name: skill(id).name, count: list.length, usual: median(list.map((e) => e.t)),
    right: median(list.filter((e) => e.ok).map((e) => e.t)), wrong: median(list.filter((e) => !e.ok).map((e) => e.t)),
    pct: pct(list.filter((e) => e.ok).length, list.length),
  })).sort((a, b) => b.usual - a.usual);
  return { skills, usual: median(timed.map((e) => e.t)), count: timed.length };
}

// ---------- Drawing ----------

const weekLabel = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** A line of the weekly pace with every point's number on it, and the target as a dashed line at 1×. */
function paceChart(weeks) {
  const W = 420, H = 190, left = 40, right = 22, top = 26, bottom = 30;
  const hi = Math.max(1.5, Math.ceil(Math.max(...weeks.map((w) => w.pace)) * 2 + 0.5) / 2), lo = Math.min(0.5, Math.floor(Math.min(...weeks.map((w) => w.pace)) * 2) / 2);
  const x = (i) => (weeks.length === 1 ? (left + W - right) / 2 : left + (i / (weeks.length - 1)) * (W - left - right));
  const y = (v) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const ticks = [];
  for (let v = lo; v <= hi + 0.001; v += 0.5) ticks.push(v);
  const every = weeks.length > 6 ? 2 : 1;
  return `<div class="chart pt-wrap"><svg class="pt-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Your usual time as a multiple of the target, week by week: ${weeks.map((w) => `week of ${weekLabel(w.start)} ${times(w.pace)}`).join(', ')}`)}">
    ${ticks.map((t) => `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${left - 8}" y="${y(t) + 5}" text-anchor="end">${times(t)}</text>`).join('')}
    <line class="goal" x1="${left}" x2="${W - right}" y1="${y(1)}" y2="${y(1)}"/><text class="axis goal-text" x="${W - right}" y="${y(1) - 6}" text-anchor="end">the target</text>
    ${weeks.length > 1 ? `<path class="line good" d="${weeks.map((w, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(w.pace).toFixed(1)}`).join('')}"/>` : ''}
    ${weeks.map((w, i) => `<circle class="dot good ${i === weeks.length - 1 ? 'end' : ''}" cx="${x(i)}" cy="${y(w.pace)}" r="${i === weeks.length - 1 ? 6 : 4}"/>
      <text class="value small" x="${x(i)}" y="${y(w.pace) - 11}" text-anchor="middle">${times(w.pace)}</text>
      ${i % every === (weeks.length - 1) % every ? `<text class="axis" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(weekLabel(w.start))}</text>` : ''}`).join('')}
  </svg></div>`;
}

function siteHtml(site) {
  if (!site?.length) {
    return `<div class="card today-game"><span><b>Puzzle times from Chess.com</b><small>Add a screen recording of your Recent Puzzles list to see your time against the target, week by week</small></span>
      <button class="btn" data-act="import">Open</button></div>`;
  }
  const weeks = weeklyPace(site);
  const g = fourGroups(site);
  const last = weeks.at(-1), first = weeks[0];
  const trend = weeks.length < 2 ? '' : Math.abs(last.pace - first.pace) < 0.1 ? 'About the same as when these weeks began.'
    : last.pace < first.pace ? `Closer to the target than in the week of ${weekLabel(first.start)} (${times(first.pace)} then).` : `Further from the target than in the week of ${weekLabel(first.start)} (${times(first.pace)} then).`;
  const cell = (label, n, mark) => `<div class="tile pt-cell"><small>${label}</small><b>${n} <i>${pct(n, g.total)}%</i></b><span class="was"><i>${mark}</i></span></div>`;
  const say = advice(g);
  return `<div class="card"><h3>Chess.com puzzles: your time against the target</h3>
      ${weeks.length ? `${paceChart(weeks)}
        <p class="lead">${last ? `Latest week: <b>${times(last.pace)}</b> the target (usually ${clock(last.mine)} where the target is ${clock(last.target)}), over ${last.count} puzzles.` : ''} ${esc(trend)}</p>
        <p class="note">Each point is one week: your usual time divided by Chess.com’s target for the same puzzles. 1.0× is exactly on target, and lower is faster. Weeks with fewer than ${ENOUGH} puzzles are left out.</p>`
      : '<p class="note">Once a week has three or more puzzles with a date, your time against the target is drawn here.</p>'}
      <h3>Rushing or overthinking?</h3>
      <div class="pt-grid">
        ${cell('Solved, inside the target', g.fastRight, '✓ quick and right')}
        ${cell('Solved, over the target', g.slowRight, '✓ right, but slow')}
        ${cell('Missed, inside the target', g.fastWrong, '✗ quick miss')}
        ${cell('Missed, over the target', g.slowWrong, '✗ slow miss')}
      </div>
      ${say ? `<p class="lead">${esc(say)}</p>` : ''}
      <p class="note">${g.total.toLocaleString()} puzzles from your Chess.com list. These are only counted here: they don’t change your rating, starlight or anything else in Knight Sky.</p>
      <button class="btn wide" data-act="import">Add another recording</button></div>`;
}

function hereHtml(log) {
  const { skills, usual, count } = timeBySkill(log);
  if (!skills.length) {
    return `<div class="card"><h3>Your time by skill</h3><p class="note">Puzzles in Knight Sky are timed from now on, from “Your turn” until you’ve solved or missed them.
      ${count ? `${count} timed so far. ` : ''}Once a skill has ${ENOUGH}, your usual time for it shows here, so you can see which kinds of puzzle take you longest.</p></div>`;
  }
  const longest = Math.max(...skills.map((s) => s.usual));
  return `<div class="card"><h3>Your time by skill</h3>
    <p class="lead">Across ${count} timed puzzle${count === 1 ? '' : 's'} here, you usually take <b>${clock(usual)}</b>.</p>
    <div class="sp-scroll"><table class="sp-table pt-skills"><thead><tr><th>Skill</th><th>Usual</th><th>If right</th><th>If missed</th><th>Solved</th></tr></thead>
      <tbody>${skills.map((s) => `<tr><td>${esc(s.name)}<span class="pt-bar" style="width:${Math.max(4, Math.round((s.usual / longest) * 100))}%"></span></td>
        <td><b>${clock(s.usual)}</b></td><td>${s.right === null ? '–' : clock(s.right)}</td><td>${s.wrong === null ? '–' : clock(s.wrong)}</td><td>${s.pct}%</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Slowest first; the bar under each skill is its usual time. “If right” and “If missed” are your usual times for the ones you solved and the ones you didn’t. Timed from “Your turn” until the puzzle is solved or missed, with the app in view. Usual time is the middle one, so a puzzle left open doesn’t skew it. Timing changes nothing else: no rating, no starlight.</p></div>`;
}

/** The cards for the Progress page. site: the saved Chess.com puzzles (or null while they load); log: the learning log. */
export function puzzleTimesHtml({ site, log }) {
  return hereHtml(log || []) + (site === null ? '' : siteHtml(site));
}
