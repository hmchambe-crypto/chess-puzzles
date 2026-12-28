// Leagues: a weekly ladder that works with a handful of friends, or alone.
//
// Practice earns starlight, which is the app's XP. It counts toward the week's
// league and adds up for good into levels. On days when something is going on
// in the real sky (js/events.js) it counts double or more. None of it ever
// changes a rating: ratings only move by how the chess goes.
//
// Reach your league's goal by the end of the week
// (Monday to Sunday) and you move up one. The eight leagues are the heavens of
// the Greek sky, from the nearest out: the seven wanderers, then the fixed stars.
// Moving up never depends on how many people play: friends only share a table
// of the week's starlight (see supabase/migrations/*_leagues.sql). Until that is
// set up, or when nobody is logged in, the ladder works the same without the table.

import * as online from './online.js';
import { badgeSvg } from './badge-art.js';
import { eventOn, multAt, upcoming, dayKey, WORDS } from './events.js';

const DAY = 86400000;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** goal: starlight in a week to move up. */
export const LEAGUES = [
  { name: 'Moon', goal: 60 },
  { name: 'Mercury', goal: 80 },
  { name: 'Venus', goal: 100 },
  { name: 'Sun', goal: 120 },
  { name: 'Mars', goal: 150 },
  { name: 'Jupiter', goal: 180 },
  { name: 'Saturn', goal: 220 },
  { name: 'Fixed Stars', goal: 260 },
];
const TOP = LEAGUES.length - 1;
/** Starlight for each thing. Going back over what went wrong is worth more than playing a lot. */
export const EARN = { right: 10, tried: 3, game: 25, review: 20, comeback: 10 };
/** Every 5 levels or so carries the name of a Greek who studied the sky. */
const TITLES = [[1, 'Thales'], [5, 'Anaximander'], [10, 'Pythagoras'], [15, 'Eudoxus'], [20, 'Aristarchus'], [25, 'Eratosthenes'], [30, 'Hipparchus'], [40, 'Ptolemy']];
/** Starlight needed to reach a level: 0, 100, 300, 600, 1000… */
export const levelStart = (level) => 50 * (level - 1) * level;
export const levelOf = (total) => Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, total)) / 50)) / 2);
export const titleOf = (level) => TITLES.filter(([from]) => level >= from).at(-1)[1];
/** Under this share of the goal, a week drops you one league. */
const KEEP = 1 / 3;
const keepOf = (level) => Math.ceil(LEAGUES[level].goal * KEEP);
const title = (level) => (level === TOP ? 'the Fixed Stars' : `the ${LEAGUES[level].name} League`);

const num = (n) => Math.round(n).toLocaleString('en-US');
const EVENT_ART = { shower: 'aurora', moon: 'moon', eclipse: 'eclipse' };
const pad = (n) => String(n).padStart(2, '0');
const key = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Midnight on the Monday of the week `t` is in. */
export function monday(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
const nextMonday = (t) => { const d = new Date(monday(t)); d.setDate(d.getDate() + 7); return d.getTime(); };

/**
 * Starlight for each day, from what the app still remembers: answers in puzzles and drills, games the coach
 * went through, games gone through in the review, and missed puzzles solved when they came back.
 */
function earned(d) {
  const days = {};
  const add = (at, pts) => { if (at) { const k = dayKey(at); days[k] = (days[k] || 0) + Math.round(pts * multAt(at)); } };
  for (const e of d.log || []) if (e.src !== 'game') add(e.at, e.ok ? EARN.right : EARN.tried);
  // Not games brought over from another site (they carry the day they were played): a whole history at once isn't a week's work.
  for (const g of Object.values(d.games || {})) if (!g.played) add(g.at, EARN.game);
  for (const r of Object.values(d.landed || {})) add(r.at, EARN.review);
  for (const b of Object.values(d.back || {})) if (!b.gone && (b.done || b.step > 0)) add(b.at, EARN.comeback);
  return days;
}

/**
 * Keeps each day's starlight in d.star, so it stays counted after the app has forgotten the details.
 * A day's number only goes up. True if anything changed.
 */
export function bank(d) {
  const star = (d.star ||= {});
  let changed = false;
  for (const [day, pts] of Object.entries(earned(d))) if (pts > (star[day] || 0)) { star[day] = pts; changed = true; }
  return changed;
}

/** Starlight earned in the week that starts at `start`. */
export function starlight(d, start) {
  bank(d);
  let n = 0;
  for (let i = 0; i < 7; i++) { const t = new Date(start); t.setDate(t.getDate() + i); n += d.star[dayKey(t.getTime())] || 0; }
  return n;
}

/** All the starlight ever earned. */
export const totalOf = (d) => { bank(d); return Object.values(d.star).reduce((a, b) => a + b, 0); };

/** Where a week leaves someone: 1 up, -1 down, 0 stay. */
export const moveFor = (level, pts) => (pts >= LEAGUES[level].goal && level < TOP ? 1 : pts < keepOf(level) && level > 0 ? -1 : 0);

export class Leagues {
  /** onLevel(level, title): a new level was reached. */
  constructor({ learn, onLevel }) {
    this.learn = learn;
    this.onLevel = onLevel;
    this.table = null;   // friends' week from the server: { rows, at }, or { off: true } when it can't be had
    this.asking = false;
  }

  /** { level, week: the Monday it counts, last: { week, pts, move, level } | null }. A new week settles the one before. */
  state(now = Date.now()) {
    const d = this.learn.d;
    const week = key(monday(now));
    const l = (d.league ||= { level: 0, week, at: now, last: null });
    if (l.week < week) {
      const pts = starlight(d, new Date(`${l.week}T00:00`).getTime());
      const move = moveFor(l.level, pts);
      l.last = { week: l.week, pts, move, level: l.level };
      l.level += move;
      l.week = week;
      l.at = now;
      this.table = null;
      this.learn.save();
    }
    return l;
  }

  /** Looks soon, once things have settled. */
  tickSoon(ms = 700) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), ms);
  }

  /** Banks the day's starlight, and says so when it reaches a new level. */
  tick(now = Date.now()) {
    const d = this.learn.d;
    const changed = bank(d);
    const level = levelOf(totalOf(d));
    const xp = d.xp;
    if (!xp) d.xp = { level, at: now };  // XP is new on this device: the level it starts at isn't news
    else if (level > xp.level) {
      d.xp = { level, at: now };
      this.onLevel?.(level, titleOf(level));
    }
    if (changed || !xp || level > xp.level) this.learn.save();
    this.meteors(now);
  }

  /** Meteors cross the sky while a shower is on. */
  meteors(now = Date.now()) {
    const on = eventOn(now)?.kind === 'shower';
    document.body.classList.toggle('meteor-shower', on);
    if (on && !$('meteors')) document.body.insertAdjacentHTML('afterbegin', `<div id="meteors" aria-hidden="true">${'<i></i>'.repeat(5)}</div>`);
  }

  /** XP in numbers: { total, level, title, from, to: starlight where this level starts and ends }. */
  xp() {
    const total = totalOf(this.learn.d), level = levelOf(total);
    return { total, level, title: titleOf(level), from: levelStart(level), to: levelStart(level + 1) };
  }

  /** A card for the day's event, or ''. */
  eventHtml(now = Date.now()) {
    const e = eventOn(now);
    if (!e) return '';
    return `<div class="card event-card"><span class="badge-pic-box">${badgeSvg(EVENT_ART[e.kind])}</span>
      <span><small>Today</small><b>${esc(e.name)}</b><span>${WORDS[e.mult]} starlight for everything you do${e.kind === 'shower' ? ', tonight and tomorrow' : ' today'}.</span></span></div>`;
  }

  /** This week in numbers. */
  now(now = Date.now()) {
    const l = this.state(now);
    const pts = starlight(this.learn.d, monday(now));
    const { goal } = LEAGUES[l.level];
    return { level: l.level, pts, goal, keep: keepOf(l.level), last: l.last, daysLeft: Math.max(1, Math.ceil((nextMonday(now) - now) / DAY)) };
  }

  /** Friends' starlight this week, and this player's sent along. Quiet when it can't be had. */
  async load(redraw) {
    if (this.asking || !online.available || !online.remembered()) return;
    if (this.table?.off || (this.table && Date.now() - this.table.at < 60000)) return;
    this.asking = true;
    try {
      const { level, pts } = this.now();
      const reply = await online.rpc('league_week', { pts, lvl: level });
      this.table = { rows: reply.rows || [], at: Date.now() };
    } catch {
      this.table = { off: true };  // not logged in after all, or the leagues aren't set up on the server yet
    } finally {
      this.asking = false;
    }
    redraw?.();
  }

  // ---------- Drawing ----------

  /** In words: what this week still takes. */
  ask(w) {
    const up = w.level < TOP ? `Reach ${w.goal} by Sunday night to move up to ${title(w.level + 1)}.` : 'This is the outermost heaven. Hold it.';
    const down = w.level > 0 ? ` Under ${w.keep} and you drop back to ${title(w.level - 1)}.` : '';
    if (w.level < TOP && w.pts >= w.goal) return `Goal reached. You move up to ${title(w.level + 1)} on Monday.`;
    return up + (w.pts >= w.keep ? '' : down);
  }

  /** The card on the Progress page. */
  cardHtml() {
    const w = this.now();
    const x = this.xp();
    return `<div class="card league-card"><h3>League and XP</h3>
      <div class="league-row"><span class="badge-pic-box">${badgeSvg(`league-${w.level}`)}</span>
        <div><b>${esc(LEAGUES[w.level].name)}${w.level === TOP ? '' : ' League'} · Level ${x.level}</b><span>${w.pts} of ${w.goal} starlight this week · ${num(x.total)} XP in all</span>
        <progress max="${w.goal}" value="${Math.min(w.pts, w.goal)}" aria-hidden="true"></progress></div></div>
      <button class="btn wide" data-act="leagues">Open leagues</button></div>`;
  }

  tableHtml(w) {
    if (!online.available) return '';
    if (!online.remembered()) return '<div class="card"><h3>Friends this week</h3><p class="note">Log in under Play, Friends, and your friends’ starlight for the week shows up here.</p></div>';
    if (!this.table) return '<div class="card"><h3>Friends this week</h3><p class="note">Looking…</p></div>';
    if (this.table.off) return '';
    // This device knows the player's own number best.
    const rows = this.table.rows.map((r) => (r.me ? { ...r, points: Math.max(r.points, w.pts), level: w.level } : r)).sort((a, b) => b.points - a.points || a.username.localeCompare(b.username));
    const alone = rows.length < 2;
    return `<div class="card"><h3>Friends this week</h3>
      <div class="league-table" role="table">${rows.map((r, i) => `<div role="row" class="${r.me ? 'me' : ''}">
        <span class="rank" role="cell">${i + 1}</span><span class="badge-pic-box" role="cell">${badgeSvg(`league-${Math.min(TOP, r.level)}`, { label: LEAGUES[Math.min(TOP, r.level)].name })}</span>
        <span role="cell"><b>${esc(r.username)}${r.me ? ' (you)' : ''}</b><small>${esc(LEAGUES[Math.min(TOP, r.level)].name)}${i === 0 && r.points > 0 && !alone ? ' · Leading' : ''}</small></span>
        <span class="pts" role="cell">${r.points}</span></div>`).join('')}</div>
      <p class="note">${alone ? 'Add a friend under Play, Friends, and they show up here.' : 'Everyone moves up by reaching their own league’s goal, so you can all climb in the same week.'}</p></div>`;
  }

  render() {
    const w = this.now();
    const lg = LEAGUES[w.level];
    const last = w.last;
    const lastLine = last ? `Last week: ${last.pts} starlight in ${title(last.level)}. ${last.move > 0 ? `You moved up to ${title(last.level + 1)}.` : last.move < 0 ? `You dropped back to ${title(last.level - 1)}.` : 'You held your place.'}` : '';
    const x = this.xp();
    const soon = upcoming(Date.now(), 4);
    const when = (e) => `${new Date(e.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${e.days === 1 ? 'tomorrow' : `in ${e.days} days`}`;
    $('leagues-panel').innerHTML = `
      ${this.eventHtml()}
      <div class="badge-head"><button class="btn" data-act="progress" aria-label="Back to Progress">‹ Progress</button><h2>Leagues</h2>
        <span>${w.daysLeft === 1 ? 'Last day of the week' : `${w.daysLeft} days left this week`}</span></div>
      <div class="card badge-spot"><span class="badge-pic-box">${badgeSvg(`league-${w.level}`, { label: lg.name })}</span>
        <div><small class="badge-kind">League ${w.level + 1} of ${LEAGUES.length}</small><b>${esc(lg.name)}${w.level === TOP ? '' : ' League'}</b>
        <span>${w.pts} of ${w.goal} starlight this week</span><progress max="${w.goal}" value="${Math.min(w.pts, w.goal)}" aria-hidden="true"></progress>
        <span class="muted">${esc(this.ask(w))}</span>${lastLine ? `<span class="muted">${esc(lastLine)}</span>` : ''}</div></div>
      <div class="card badge-spot xp-spot"><span class="badge-pic-box">${badgeSvg('starburst')}</span>
        <div><small class="badge-kind">XP</small><b>Level ${x.level} · ${esc(x.title)}</b>
        <span>${num(x.total)} starlight in all</span><progress max="${x.to - x.from}" value="${x.total - x.from}" aria-hidden="true"></progress>
        <span class="muted">${num(x.to - x.total)} more to level ${x.level + 1}. Starlight is your XP: it counts toward this week’s league, and adds up for good here.</span></div></div>
      ${this.tableHtml(w)}
      <div class="card"><h3>Coming up in the sky</h3>
        ${soon.map((e) => `<div class="skill-row event-row"><span class="badge-pic-box">${badgeSvg(EVENT_ART[e.kind])}</span><span><b>${esc(e.name)}</b><small>${when(e)}</small></span>
          <span class="lv"><small>${WORDS[e.mult].replace(' the', '')} starlight</small></span></div>`).join('')}
        <p class="note">These follow the real sky: meteor showers double your starlight for two days, a full moon adds half for a day, and an eclipse triples it. They never change a rating.</p></div>
      <div class="card"><h3>The ladder</h3>
        <div class="league-ladder">${LEAGUES.map((l, i) => `<div class="${i === w.level ? 'here' : i < w.level ? 'passed' : 'ahead'}">
          <span class="badge-pic-box">${badgeSvg(`league-${i}`, { locked: i > w.level, label: l.name })}</span><b>${esc(l.name)}</b>
          <small>${i === w.level ? 'You are here' : i < w.level ? 'Passed' : `${l.goal} a week`}</small></div>`).join('')}</div>
        <p class="note">The Greeks counted seven wanderers circling the Earth, each one farther out, and beyond them the fixed stars.</p></div>
      <div class="card"><h3>How starlight is earned</h3>
        <div class="summary league-earn"><div><strong>${EARN.right}</strong><span class="stat-label">A right answer</span></div><div><strong>${EARN.tried}</strong><span class="stat-label">A miss, for trying</span></div><div><strong>${EARN.game}</strong><span class="stat-label">A finished game</span></div>
          <div><strong>${EARN.review}</strong><span class="stat-label">Going through a game</span></div><div><strong>+${EARN.comeback}</strong><span class="stat-label">A missed puzzle, solved</span></div></div>
        <p class="note">Puzzles and safety drills count for each answer. A game counts once the coach has gone through it, which takes 8 moves or more. Going back over your games and your misses earns the most, because that is what makes you stronger. The week runs Monday to Sunday.</p></div>`;
    this.load(() => { if (!$('leagues-panel').hidden) this.render(); });
  }
}
