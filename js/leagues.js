// Leagues: a weekly ladder that works with a handful of friends, or alone.
//
// Practice earns starlight. Reach your league's goal by the end of the week
// (Monday to Sunday) and you move up one. The eight leagues are the heavens of
// the Greek sky, from the nearest out: the seven wanderers, then the fixed stars.
// Moving up never depends on how many people play: friends only share a table
// of the week's starlight (see supabase/migrations/*_leagues.sql). Until that is
// set up, or when nobody is logged in, the ladder works the same without the table.

import * as online from './online.js';
import { badgeSvg } from './badge-art.js';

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
export const EARN = { right: 10, tried: 3, game: 25 };
/** Under this share of the goal, a week drops you one league. */
const KEEP = 1 / 3;
const keepOf = (level) => Math.ceil(LEAGUES[level].goal * KEEP);
const title = (level) => (level === TOP ? 'the Fixed Stars' : `the ${LEAGUES[level].name} League`);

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

/** Starlight earned in the week that starts at `start`: answers in puzzles and drills, and games the coach went through. */
export function starlight(d, start) {
  const end = nextMonday(start + DAY);
  const inWeek = (at) => at >= start && at < end;
  let n = 0;
  for (const e of d.log || []) if (e.src !== 'game' && inWeek(e.at)) n += e.ok ? EARN.right : EARN.tried;
  // Not games brought over from another site (they carry the day they were played): a whole history at once isn't a week's work.
  for (const g of Object.values(d.games || {})) if (!g.played && inWeek(g.at)) n += EARN.game;
  return n;
}

/** Where a week leaves someone: 1 up, -1 down, 0 stay. */
export const moveFor = (level, pts) => (pts >= LEAGUES[level].goal && level < TOP ? 1 : pts < keepOf(level) && level > 0 ? -1 : 0);

export class Leagues {
  constructor({ learn }) {
    this.learn = learn;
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
    return `<div class="card league-card"><h3>League</h3>
      <div class="league-row"><span class="badge-pic-box">${badgeSvg(`league-${w.level}`)}</span>
        <div><b>${esc(LEAGUES[w.level].name)}${w.level === TOP ? '' : ' League'}</b><span>${w.pts} of ${w.goal} starlight this week</span>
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
    $('leagues-panel').innerHTML = `
      <div class="badge-head"><button class="btn" data-act="progress" aria-label="Back to Progress">‹ Progress</button><h2>Leagues</h2>
        <span>${w.daysLeft === 1 ? 'Last day of the week' : `${w.daysLeft} days left this week`}</span></div>
      <div class="card badge-spot"><span class="badge-pic-box">${badgeSvg(`league-${w.level}`, { label: lg.name })}</span>
        <div><small class="badge-kind">League ${w.level + 1} of ${LEAGUES.length}</small><b>${esc(lg.name)}${w.level === TOP ? '' : ' League'}</b>
        <span>${w.pts} of ${w.goal} starlight this week</span><progress max="${w.goal}" value="${Math.min(w.pts, w.goal)}" aria-hidden="true"></progress>
        <span class="muted">${esc(this.ask(w))}</span>${lastLine ? `<span class="muted">${esc(lastLine)}</span>` : ''}</div></div>
      ${this.tableHtml(w)}
      <div class="card"><h3>The ladder</h3>
        <div class="league-ladder">${LEAGUES.map((l, i) => `<div class="${i === w.level ? 'here' : i < w.level ? 'passed' : 'ahead'}">
          <span class="badge-pic-box">${badgeSvg(`league-${i}`, { locked: i > w.level, label: l.name })}</span><b>${esc(l.name)}</b>
          <small>${i === w.level ? 'You are here' : i < w.level ? 'Passed' : `${l.goal} a week`}</small></div>`).join('')}</div>
        <p class="note">The Greeks counted seven wanderers circling the Earth, each one farther out, and beyond them the fixed stars.</p></div>
      <div class="card"><h3>How starlight is earned</h3>
        <div class="summary league-earn"><div><strong>${EARN.right}</strong><span class="stat-label">A right answer</span></div><div><strong>${EARN.tried}</strong><span class="stat-label">A miss, for trying</span></div><div><strong>${EARN.game}</strong><span class="stat-label">A finished game</span></div></div>
        <p class="note">Puzzles and safety drills count for each answer. A game counts once the coach has gone through it, which takes 8 moves or more. The week runs Monday to Sunday.</p></div>`;
    this.load(() => { if (!$('leagues-panel').hidden) this.render(); });
  }
}
