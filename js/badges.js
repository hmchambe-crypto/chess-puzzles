// Badges: what they are, how each one is earned, the Badges page and the note
// that shows when one is earned. The pictures are in js/badge-art.js.
//
// Three families. Night-sky medallions are for milestones, marble coins are for
// how you play, and bronze shields are for tactics landed in your own games,
// which the game review counts (learn.landed in js/learn.js).
//
// Nearly everything is worked out from what the app already remembers, so a
// badge can't be missed: after anything changes, `check` looks at all of them.

import { badgeSvg } from './badge-art.js';
import { GROUPS } from './skills.js';

const DAY = 86400000;
const WEEK = 7 * DAY;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export const FAMILIES = [
  { id: 'sky', name: 'Astronomy', note: 'Milestones, on a night-sky medallion' },
  { id: 'mind', name: 'Greek philosophy', note: 'How you play, on a marble coin' },
  { id: 'arms', name: 'Skills from your games', note: 'Tactics you land in real games, on a bronze shield' },
];

/** A tactic badge: landed 10 times in the player's own games. `skills` are ids from js/skills.js. */
const LANDED = 10;
const arms = (id, name, skills, what, flavor) => ({ id, fam: 'arms', name, need: LANDED, how: `Land ${LANDED} ${what} in your own games`, flavor, have: (s) => skills.reduce((n, k) => n + (s.landed[k] || 0), 0), skills });

/**
 * need: the number to reach. have(s): where the player is, from `stats`.
 * unit: how to say progress, when "3 of 10" wouldn't read well.
 */
export const BADGES = [
  // Astronomy
  { id: 'first', fam: 'sky', name: 'First Light', need: 1, how: 'Solve your first puzzle', flavor: 'Every star map starts with one point of light.', have: (s) => s.solved },
  { id: 'stargazer', fam: 'sky', name: 'Stargazer', need: 100, how: 'Solve 100 puzzles', flavor: 'The more you look up, the more you see.', have: (s) => s.solved },
  { id: 'galaxy', fam: 'sky', name: 'Galaxy', need: 1000, how: 'Solve 1,000 puzzles', flavor: 'A thousand lights, turning as one.', have: (s) => s.solved },
  { id: 'crescent', fam: 'sky', name: 'Crescent Moon', need: 7, how: 'Keep a 7-day streak', flavor: 'A first sliver, growing every night.', have: (s) => s.streak, unit: 'days' },
  { id: 'moon', fam: 'sky', name: 'Full Moon', need: 28, how: 'Keep a 28-day streak', flavor: 'One full trip around, without going dark.', have: (s) => s.streak, unit: 'days' },
  { id: 'orbit', fam: 'sky', name: 'Orbit', need: 100, how: 'Practice on 100 different days', flavor: 'Keep coming around and it becomes a path.', have: (s) => s.days, unit: 'days' },
  { id: 'aurora', fam: 'sky', name: 'Aurora', need: 10, how: 'Solve 10 puzzles in a row', flavor: 'When everything lines up, the sky lights up.', have: (s) => s.row },
  { id: 'pulsar', fam: 'sky', name: 'Pulsar', need: 25, how: 'Solve 25 puzzles in a row', flavor: 'Right on the beat, every time.', have: (s) => s.row },
  { id: 'starburst', fam: 'sky', name: 'Starburst', need: 100, how: 'Gain 100 puzzle rating points within 7 days', flavor: 'A sudden jump in brightness.', have: (s) => s.gain, unit: 'points' },
  { id: 'zenith', fam: 'sky', name: 'Zenith', need: 1500, how: 'Reach a puzzle rating of 1500', flavor: 'The point straight overhead.', have: (s) => s.rating, unit: 'rating' },
  { id: 'hole', fam: 'sky', name: 'Event Horizon', need: 1000, how: 'Reach a game rating of 1000', flavor: 'Past this line there is no going back.', have: (s) => s.gameRating, unit: 'rating' },
  { id: 'eclipse', fam: 'sky', name: 'Eclipse', need: 1, how: 'Beat a coach rated 200 or more above your game rating, with no hints or take-backs', flavor: 'For a moment, the smaller body covers the sun.', have: (s) => s.feats.upset || 0 },
  { id: 'const', fam: 'sky', name: 'Constellation', need: 3, how: 'Bring every star in one My sky group to level 3', flavor: 'Scattered skills, joined into one shape.', have: (s) => s.group, unit: 'level' },
  { id: 'atlas', fam: 'sky', name: 'Atlas', need: 5, how: 'Learn all 64 squares in the squares trainer', flavor: 'He held up the whole sky. You only need the board.', have: (s) => s.squares, unit: 'level' },
  { id: 'deepfield', fam: 'sky', name: 'Deep Field', need: 4, how: 'Find a checkmate 4 moves ahead in Look ahead', flavor: 'Look long enough at an empty patch and it fills with galaxies.', have: (s) => s.ahead, unit: 'moves' },
  { id: 'bigbang', fam: 'sky', name: 'Big Bang', need: 1, how: 'Win your first game', flavor: 'Everything after starts here.', have: (s) => s.feats.wins || 0 },
  { id: 'binary', fam: 'sky', name: 'Binary Star', need: 1, how: 'Finish a game with a friend', flavor: 'Two stars, each pulling the other along.', have: (s) => s.feats.friends || 0 },
  // Greek philosophy
  { id: 'examined', fam: 'mind', name: 'The Examined Life', need: 1, how: 'Go through one of your finished games on the analysis board', flavor: 'Socrates: the unexamined life is not worth living.', have: (s) => s.reviewed },
  { id: 'temple', fam: 'mind', name: 'Know Thyself', need: 10, how: 'Go through 10 of your finished games', flavor: 'The words carved over the temple at Delphi.', have: (s) => s.reviewed },
  { id: 'gadfly', fam: 'mind', name: 'The Gadfly', need: 10, how: 'Ask the coach 10 questions', flavor: 'Socrates called himself a gadfly: small, and it never stops asking.', have: (s) => s.feats.asked || 0 },
  { id: 'owl', fam: 'mind', name: 'The Socratic Method', need: 50, how: 'Ask the coach 50 questions', flavor: 'Wisdom starts with admitting what you do not know.', have: (s) => s.feats.asked || 0 },
  { id: 'stoic', fam: 'mind', name: 'The Stoic', need: 1, how: 'Win a game after being clearly behind', flavor: 'The storm is not up to you. Standing is.', have: (s) => s.stoic },
  { id: 'cave', fam: 'mind', name: 'Plato’s Cave', need: 25, how: 'Solve 25 puzzles you once missed', flavor: 'Turn around, and see what cast the shadow.', have: (s) => s.comebacks },
  { id: 'mean', fam: 'mind', name: 'The Golden Mean', need: 6, how: 'In one week, do all six: puzzles, a safety drill, the squares trainer, an opening line, Look ahead and a game', flavor: 'Aristotle: the best path runs between extremes.', have: (s) => s.parts, unit: 'parts' },
  { id: 'lantern', fam: 'mind', name: 'Diogenes’ Lantern', need: 1, how: 'Solve a puzzle rated 300 or more above your rating', flavor: 'Searching in daylight for the one honest move.', have: (s) => s.hard },
  { id: 'academy', fam: 'mind', name: 'The Academy', need: 5, how: 'Know 5 opening lines from memory', flavor: 'Plato taught under the olive trees.', have: (s) => s.lines, unit: 'lines' },
  { id: 'library', fam: 'mind', name: 'Library of Alexandria', need: 20, how: 'Know 20 opening lines from memory', flavor: 'Everything worth knowing, kept on scrolls.', have: (s) => s.lines, unit: 'lines' },
  { id: 'tortoise', fam: 'mind', name: 'Zeno’s Tortoise', need: 30, how: 'Practice on 30 different days', flavor: 'Keep moving and even Achilles can’t catch you.', have: (s) => s.days, unit: 'days' },
  { id: 'river', fam: 'mind', name: 'Heraclitus’ River', need: 500, how: 'Solve 500 puzzles', flavor: 'You never step into the same river twice.', have: (s) => s.solved },
  { id: 'harmony', fam: 'mind', name: 'Pythagoras’ Harmony', need: 1, how: 'Win a game with no costly moves', flavor: 'Ten points in perfect order.', have: (s) => s.clean },
  { id: 'laurels', fam: 'mind', name: 'Nike’s Laurels', need: 10, how: 'Win 10 games', flavor: 'The wreath goes to whoever keeps showing up to win.', have: (s) => s.feats.wins || 0, unit: 'wins' },
  { id: 'odyssey', fam: 'mind', name: 'The Odyssey', need: 25, how: 'Finish 25 games', flavor: 'A long way home, one game at a time.', have: (s) => s.feats.games || 0, unit: 'games' },
  // Skills from your games
  arms('trident', 'Poseidon’s Trident', ['fork'], 'forks', 'One strike, more than one point.'),
  arms('medusa', 'Medusa’s Gaze', ['pin'], 'pins', 'One look, and it can’t move.'),
  arms('spear', 'Achilles’ Spear', ['skewer'], 'skewers', 'Through the first, into the one behind.'),
  arms('horse', 'Trojan Horse', ['discovered'], 'discovered attacks', 'The danger was hidden inside the whole time.'),
  arms('sandal', 'Hermes’ Sandals', ['loose'], 'captures of unprotected pieces', 'The god of thieves takes whatever is left unguarded.'),
  arms('labyrinth', 'The Labyrinth', ['backrank'], 'back-rank mates', 'Walled in by its own pawns, with no way out.'),
  arms('bolt', 'Zeus’ Thunderbolt', ['mate1', 'mate2', 'mate3'], 'checkmates you saw coming', 'The last word in any argument.'),
  arms('olympus', 'Mount Olympus', ['passed'], 'pawn runs to the last row', 'A pawn climbs the mountain and comes back a queen.'),
  arms('fire', 'Prometheus’ Fire', ['combo'], 'combinations', 'Give something up first, and win more back.'),
];

const BY_ID = new Map(BADGES.map((b) => [b.id, b]));
export const badge = (id) => BY_ID.get(id);
/** The badge for a skill landed in games, or undefined. */
export const skillBadge = (skillId) => BADGES.find((b) => b.skills?.includes(skillId));

/** Everything the badges go by, worked out from what the app remembers. */
export function stats({ state, learn, gameRating = 0, now = Date.now() }) {
  const d = learn.d;
  const since = now - WEEK;

  // The biggest climb of the puzzle rating within any 7 days.
  const trend = Object.entries(d.trend || {}).filter(([, r]) => Number.isFinite(r.puzzle)).sort(([a], [b]) => (a < b ? -1 : 1));
  let gain = 0;
  for (let i = 1; i < trend.length; i++) {
    for (let j = i - 1; j >= 0 && Date.parse(trend[i][0]) - Date.parse(trend[j][0]) <= WEEK; j--) gain = Math.max(gain, trend[i][1].puzzle - trend[j][1].puzzle);
  }

  // A recent puzzle that was rated far above the player when they solved it.
  let hard = 0, rating = state.rating;
  for (const h of state.history || []) {
    rating -= h.delta || 0;
    if (h.result === 'win' && h.rating - rating >= 300) hard = 1;
  }

  const games = Object.values(d.games || {});
  const lines = Object.values(d.openings?.lines || {});
  const some = (list, test) => (list.some(test) ? 1 : 0);
  const landed = Object.fromEntries((learn.landed?.() || []).map((r) => [r.id, r.n]));
  const feats = learn.d.feats || {};
  return {
    feats, landed, gain, hard,
    solved: state.solved || 0,
    row: state.bestStreak || 0,
    rating: state.started || state.games ? state.rating : 0,
    gameRating: gameRating || 0,
    streak: learn.streak(now),
    days: Object.keys(d.days || {}).length,
    group: Math.max(...GROUPS.map((g) => Math.min(...g.skills.map((s) => learn.level(s.id))))),
    squares: learn.level('all64'),
    ahead: learn.ahead.best || 0,
    // The review keeps one entry for each game it has gone through.
    reviewed: Math.max(feats.reviewed || 0, Object.keys(d.landed || {}).length),
    comebacks: Object.values(d.back || {}).filter((b) => !b.gone && (b.done || b.step > 0)).length,
    lines: lines.filter((l) => l.st === 3).length,
    stoic: some(games, (g) => g.result === 'win' && g.low <= -300),
    clean: some(games, (g) => g.result === 'win' && g.misses === 0),
    parts: some(d.log || [], (e) => e.src === 'puzzle' && e.at >= since) + some(d.log || [], (e) => e.src === 'drill' && e.at >= since)
      + some(Object.values(d.squares || {}), (q) => q.at >= since) + some(lines, (l) => l.at >= since)
      + (learn.ahead.at >= since ? 1 : 0) + some(games, (g) => g.at >= since),
  };
}

const num = (n) => Math.round(n).toLocaleString('en-US');

/** Where a locked badge stands, in a few words. */
function progressText(b, have) {
  if (b.need === 1) return 'Not yet';
  if (b.unit === 'rating') return have ? `${num(have)} of ${num(b.need)}` : `Reach ${num(b.need)}`;
  if (b.unit === 'level') return `Level ${have} of ${b.need}`;
  return `${num(Math.min(have, b.need))} of ${num(b.need)}`;
}

const dateText = (at) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export class Badges {
  /**
   * gameRating(): the player's best game rating, or 0. open(): shows the Badges page.
   * sound(): plays when a badge is earned.
   */
  constructor({ learn, getState, gameRating, open, sound }) {
    Object.assign(this, { learn, getState, gameRating, open, sound });
    this.shown = null;    // the badge whose card is open on the page
    this.queue = [];      // notes still to show
    this.timer = null;
    this.showing = null;
  }

  stats() {
    return stats({ state: this.getState(), learn: this.learn, gameRating: this.gameRating() });
  }

  /** Every badge with where the player stands: [{ ...badge, have, at: when it was earned or 0 }]. */
  list(s = this.stats()) {
    const earned = this.learn.d.badges || {};
    return BADGES.map((b) => ({ ...b, have: b.have(s) || 0, at: earned[b.id] || 0 }));
  }

  /** Looks soon, once things have settled. */
  checkSoon(ms = 500) {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => this.check(), ms);
  }

  /** Gives the badges that have been earned since the last look. */
  check() {
    clearTimeout(this.checkTimer);
    const first = !this.learn.d.badges;  // badges are new on this device: what was earned before isn't news
    const fresh = this.list().filter((b) => !b.at && b.have >= b.need);
    if (!fresh.length && !first) return;
    this.learn.award(fresh.map((b) => b.id));
    if (!fresh.length) return;
    if (first || fresh.length > 3) this.note({ many: fresh.length, first, art: fresh[0].id });
    else for (const b of fresh) this.note({ id: b.id });
    if ($('badges-panel') && !$('badges-panel').hidden) this.render();
  }

  // ---------- A finished game ----------

  /** game: what js/app.js's gameOver gets. Counted once, even if the game is taken back and finished again. */
  gameOver(game) {
    if (!game.result || game.pasted) return;
    const { learn } = this;
    learn.feat('games', game.id);
    if (game.vs !== 'the coach') learn.feat('friends', game.id);
    if (game.result !== 'win') return;
    learn.feat('wins', game.id);
    const c = game.coach;
    const mine = c && (c.mine || this.gameRating());
    if (c?.fair && mine && c.rating - mine >= 200) learn.feat('upset', game.id);
  }

  // ---------- The note when one is earned ----------

  /** item: { id } for a badge, { many, first, art } for several, or { custom: { art, kicker, title, text }, open } for another kind of news. */
  note(item) {
    this.queue.push(item);
    if (!this.showing) this.nextNote();
  }

  nextNote() {
    const el = $('badge-toast');
    const item = (this.showing = this.queue.shift() || null);
    if (!el) return;
    el.hidden = !item;
    if (!item) return;
    const b = badge(item.id);
    el.innerHTML = item.custom
      ? `<span class="badge-pic-box">${badgeSvg(item.custom.art)}</span><span><small>${esc(item.custom.kicker)}</small><b>${esc(item.custom.title)}</b><small>${esc(item.custom.text)}</small></span>`
      : item.many
      ? `<span class="badge-pic-box">${badgeSvg(item.art)}</span><span><small>${item.first ? 'Badges are here' : 'Badges earned'}</small><b>${item.first ? `You’ve already earned ${item.many}` : `${item.many} new badges`}</b><small>Tap to see them</small></span>`
      : `<span class="badge-pic-box">${badgeSvg(b.id)}</span><span><small>Badge earned</small><b>${esc(b.name)}</b><small>${esc(b.how)}</small></span>`;
    el.dataset.id = item.id || '';
    // Drawn again so the entrance plays for each one.
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    this.sound?.();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.nextNote(), 5000);
  }

  // ---------- The page ----------

  /** The card on the Progress page. */
  cardHtml() {
    const list = this.list();
    const earned = list.filter((b) => b.at).sort((a, b) => b.at - a.at);
    const next = closest(list)[0];
    const pics = earned.length ? earned.slice(0, 5) : list.slice(0, 5);
    return `<div class="card badge-card"><h3>Badges</h3>
      <div class="badge-strip">${pics.map((b) => `<span class="badge-pic-box">${badgeSvg(b.id, { locked: !b.at, label: b.name })}</span>`).join('')}</div>
      <p class="lead">${earned.length} of ${list.length} earned.${next ? ` Next up: <b>${esc(next.name)}</b> (${esc(progressText(next, next.have).toLowerCase())}).` : ''}</p>
      <button class="btn wide" data-act="badges">See all badges</button></div>`;
  }

  render() {
    const list = this.list();
    const earned = list.filter((b) => b.at);
    const newest = [...earned].sort((a, b) => b.at - a.at)[0];
    const pick = list.find((b) => b.id === this.shown) || newest || list[0];
    const next = closest(list).slice(0, 3);
    const tile = (b) => `<button class="badge-tile ${b.at ? 'earned' : 'locked'} ${b.id === pick.id ? 'picked' : ''}" data-badge="${b.id}" aria-pressed="${b.id === pick.id}">
      <span class="badge-pic-box">${badgeSvg(b.id, { locked: !b.at })}</span><b>${esc(b.name)}</b>
      <small>${b.at ? 'Earned' : `Locked · ${esc(progressText(b, b.have))}`}</small></button>`;
    $('badges-panel').innerHTML = `
      <div class="badge-head"><button class="btn" data-act="progress" aria-label="Back to Progress">‹ Progress</button><h2>Badges</h2>
        <span>${earned.length} of ${list.length} earned</span></div>
      <progress class="badge-bar" max="${list.length}" value="${earned.length}" aria-label="Badges earned"></progress>
      <div class="card badge-spot" id="badge-spot" aria-live="polite">${spotHtml(pick)}</div>
      ${next.length ? `<div class="card"><h3>Closest to earning</h3>${next.map((b) => `<button class="skill-row badge-next" data-badge="${b.id}">
        <span class="badge-pic-box">${badgeSvg(b.id, { locked: true })}</span><span><b>${esc(b.name)}</b><small>${esc(b.how)}</small>${barHtml(b)}</span>
        <span class="lv"><small>${esc(progressText(b, b.have))}</small></span></button>`).join('')}</div>` : ''}
      ${FAMILIES.map((fam) => {
        const mine = list.filter((b) => b.fam === fam.id);
        return `<section class="badge-family"><div class="badge-family-head"><h3>${fam.name}</h3><span>${fam.note} · ${mine.filter((b) => b.at).length} of ${mine.length}</span></div>
          <div class="badge-grid">${mine.map(tile).join('')}</div></section>`;
      }).join('')}
      <p class="note">Badges stay earned. Skill badges come from tactics you land in your own games, counted when you go through a finished game.</p>`;
  }

  /** Opens a badge's card. */
  show(id) {
    this.shown = id;
    this.render();
    $('badge-spot').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /** Call once. */
  bind() {
    $('badges-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-badge]');
      if (btn) this.show(btn.dataset.badge);
    });
    $('badge-toast').addEventListener('click', () => {
      const go = this.showing?.open || this.open;
      this.shown = $('badge-toast').dataset.id || null;
      clearTimeout(this.timer);
      this.queue = [];
      this.nextNote();
      go();
    });
    // Questions to the coach on the analysis board, and finished games opened there.
    document.addEventListener('click', (e) => {
      if (e.target.closest('#an-ask button:not([data-ask="piece"]), #an-ai-send')) this.learn.feat('asked');
      const game = e.target.closest('#an-games [data-open="mine"]');
      if (game) this.learn.feat('reviewed', game.textContent);
    });
    // The game review says when a skill reaches its count (js/learn.js).
    document.addEventListener('skill-earned', () => this.checkSoon(0));
    // The review can leave an empty <span class="skill-badge" data-skill="fork"> beside a count, and it gets the picture.
    const fill = () => {
      const earned = this.learn.d.badges || {};
      for (const el of document.querySelectorAll('.skill-badge[data-skill]:empty')) {
        const b = skillBadge(el.dataset.skill);
        if (b) el.innerHTML = badgeSvg(b.id, { locked: !earned[b.id], label: b.name });
      }
    };
    new MutationObserver(fill).observe(document.body, { childList: true, subtree: true });
    // What was earned before badges existed, or on another device, once the app has settled.
    this.checkSoon(3000);
  }
}

/** Locked badges that have been started, the nearest to done first. */
function closest(list) {
  return list.filter((b) => !b.at && b.need > 1 && b.have > 0).sort((a, b) => b.have / b.need - a.have / a.need);
}

const barHtml = (b) => `<progress max="${b.need}" value="${Math.min(b.have, b.need)}" aria-hidden="true"></progress>`;

function spotHtml(b) {
  const fam = FAMILIES.find((x) => x.id === b.fam);
  return `<span class="badge-pic-box">${badgeSvg(b.id, { locked: !b.at, label: b.name })}</span>
    <div><small class="badge-kind">${fam.name}</small><b>${esc(b.name)}</b><span>${esc(b.how)}.</span><span class="muted"><i>${esc(b.flavor)}</i></span>
    ${b.at ? `<span class="badge-state earned">✓ Earned ${dateText(b.at)}</span>`
    : `<span class="badge-state">Locked · ${esc(progressText(b, b.have))}</span>${b.need > 1 ? barHtml(b) : ''}`}</div>`;
}
