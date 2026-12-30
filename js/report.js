// The Progress page: the last week in words and numbers, ratings over time,
// practice week by week, and costly moves game by game. It only draws; the
// numbers come from js/trends.js and what the buttons do is in js/app.js.
//
// Blue is for good news and yellow for bad, and an arrow or a word always says
// the same thing, so nothing depends on telling two colors apart.

import { playStats, score, SOURCES } from './play-stats.js';
import { RATING_KINDS, ratingName, ratingSeries, ratingChange, recentGames, weekly, summary, dateLabel } from './trends.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const DAY = 86400000;
const SHOWN_DAYS = 120;  // how far back the rating chart goes
const MIN_DAYS = 14;     // and the least it shows, so a first day isn't a lone dot in the middle

/** What each chart shows where: chart name -> [{ x, y, html }], for the box that follows the finger. */
let tips = {};

// ---------- Drawing ----------

/** Round numbers for an axis that covers lo to hi, about `count` of them. */
function niceTicks(lo, hi, count = 4) {
  const rough = (hi - lo) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/** The parts every chart shares: the frame, faint lines across, and numbers up the side. */
function frame({ W, H, ticks, left = 36, right = 12, top = 16, bottom = 22, fmt = String }) {
  const lo = ticks[0], hi = ticks.at(-1);
  const x = (fx) => left + fx * (W - left - right);
  const y = (v) => top + (1 - (v - lo) / (hi - lo || 1)) * (H - top - bottom);
  const grid = ticks.map((t) => `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis" x="${left - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('');
  return { x, y, grid, base: y(lo), left, right, W, H };
}

const xLabelsSvg = (f, labels) => labels.map(({ fx, text, anchor = 'middle' }) =>
  `<text class="axis" x="${f.x(fx)}" y="${f.H - 5}" text-anchor="${anchor}">${esc(text)}</text>`).join('');

const svg = (W, H, label, body) => `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${body}
  <line class="guide" y1="8" y2="${H - 22}" hidden/></svg><div class="chart-tip" hidden></div>`;

/**
 * A line through points: [{ fx: 0 to 1 across, v, tip }]. goal draws a dashed
 * line across with its number. The last point gets a dot and its value.
 */
function lineChart(name, { W, H = 170, points, ticks, labels, goal, fmt = String, label, tone = 'good', dots = false }) {
  const f = frame({ W, H, ticks, fmt });
  const at = points.map((p) => ({ x: f.x(p.fx), y: f.y(p.v), html: p.tip }));
  tips[name] = at;
  const last = at.at(-1), lastPoint = points.at(-1);
  const path = at.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const goalY = goal ? f.y(goal) : 0;
  // The value sits above the last dot, or below it when the goal's label is in the way.
  const valueY = last && goal && Math.abs(last.y - goalY) < 26 && last.y >= goalY ? last.y + 18 : (last?.y ?? 0) - 9;
  return svg(W, H, label, `${f.grid}${xLabelsSvg(f, labels)}
    ${goal ? `<line class="goal" x1="${f.left}" x2="${W - f.right}" y1="${goalY}" y2="${goalY}"/>
      <text class="axis goal-text" x="${f.left + 4}" y="${goalY - 5}">Goal ${fmt(goal)}</text>` : ''}
    ${at.length > 1 ? `<path class="line ${tone}" d="${path}"/>` : ''}
    ${dots || at.length < 25 ? at.slice(0, -1).map((p) => `<circle class="dot ${tone}" cx="${p.x}" cy="${p.y}" r="3"/>`).join('') : ''}
    ${last ? `<circle class="dot end ${tone}" cx="${last.x}" cy="${last.y}" r="5"/>
      <text class="value" x="${Math.min(last.x, W - 4)}" y="${valueY}" text-anchor="end">${fmt(lastPoint.v)}</text>` : ''}`);
}

/** Bars: [{ v, tip, under: text below, strong }]. Every bar has its number on top. */
function barChart(name, { W, H = 150, bars, ticks, label, tone = 'good', fmt = String, underEvery = 1, zeros = true }) {
  const f = frame({ W, H, ticks, fmt });
  const slot = (W - f.left - f.right) / bars.length;
  const w = Math.max(6, Math.min(30, slot - 6));
  tips[name] = [];
  const body = bars.map((b, i) => {
    const cx = f.x((i + 0.5) / bars.length);
    const top = f.y(b.v);
    const h = f.base - top;
    tips[name].push({ x: cx, y: top, html: b.tip });
    // Rounded at the top, square on the baseline. A zero is a short flat mark, so the game still shows.
    const shape = h < 1 ? `<rect class="bar none" x="${cx - w / 2}" y="${f.base - 2}" width="${w}" height="2"/>`
      : `<path class="bar ${tone} ${b.strong ? 'strong' : ''}" d="M${cx - w / 2} ${f.base}V${top + Math.min(4, h)}q0 ${-Math.min(4, h)} ${Math.min(4, w / 2)} ${-Math.min(4, h)}h${w - 2 * Math.min(4, w / 2)}q${Math.min(4, w / 2)} 0 ${Math.min(4, w / 2)} ${Math.min(4, h)}V${f.base}z"/>`;
    return `${shape}${slot >= 22 && (zeros || b.v) ? `<text class="value small" x="${cx}" y="${Math.min(top, f.base - 2) - 4}" text-anchor="middle">${fmt(b.v)}</text>` : ''}
      ${b.under && i % underEvery === (bars.length - 1) % underEvery ? `<text class="axis ${b.strong ? 'now' : ''}" x="${cx}" y="${H - 5}" text-anchor="middle">${esc(b.under)}</text>` : ''}`;
  }).join('');
  return svg(W, H, label, `${f.grid}${body}`);
}

// ---------- The page ----------

const ARROW = { up: '▲', down: '▼' };

/** A small tag saying how a number moved. `goodWhen` is the direction that's good news. */
function moved(now, before, goodWhen = 'up', fmt = (n) => n) {
  if (now === null || before === null || now === before) return '';
  const dir = now > before ? 'up' : 'down';
  const good = dir === goodWhen;
  return `<span class="chip ${good ? 'good' : 'bad'}"><span aria-hidden="true">${ARROW[dir]}</span> ${fmt(Math.abs(Math.round((now - before) * 10) / 10))}<span class="sr"> ${good ? 'better' : 'worse'}</span></span>`;
}

function tile(label, value, chip, was) {
  return `<div class="tile"><small>${label}</small><b>${value}</b><span class="was">${chip}${was ? ` <i>${was}</i>` : ''}</span></div>`;
}

function tilesHtml(week, before) {
  const had = before.days > 0;
  return `<div class="tiles">
    ${tile('Days practiced', `${week.days}<i> of 7</i>`, had ? moved(week.days, before.days) : '', had ? `was ${before.days}` : '')}
    ${tile('Puzzles finished', week.puzzles, had ? moved(week.puzzles, before.puzzles) : '', had ? `was ${before.puzzles}` : '')}
    ${tile('Right first try', week.pct === null ? '–' : `${week.pct}%`, moved(week.pct, before.pct, 'up', (n) => `${n}%`), before.pct === null ? '' : `was ${before.pct}%`)}
    ${tile('Games', week.games ? `${week.won}<i> won, </i>${week.lost}<i> lost${week.drawn ? `, </i>${week.drawn}<i> drawn` : ''}</i>` : '0', '', before.games ? `was ${before.won} won, ${before.lost} lost` : '')}
    ${tile('Costly moves a game', week.perGame === null ? '–' : week.perGame, moved(week.perGame, before.perGame, 'down'), before.perGame === null ? '' : `was ${before.perGame}`)}
  </div>`;
}

function summaryHtml({ better, next, week }) {
  const empty = week.puzzles || week.games
    ? 'Nothing to compare with yet. After a second week of practice, what got better shows up here.'
    : 'Nothing in the last 7 days yet. Solve some puzzles or play a game, and this fills in.';
  return `<div class="card report-words">
    <h3>What got better</h3>
    ${better.length ? `<ul class="report-list good">${better.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : `<p class="note">${empty}</p>`}
    <h3>Work on next</h3>
    ${next.length ? `<ul class="report-list next">${next.map((n) => `<li><span>${esc(n.text)}</span>
      ${n.act ? `<button class="btn" data-act="${n.act}" data-id="${esc(n.id || '')}">${n.button}</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="note">Nothing stands out. Keep doing what you’re doing.</p>'}
  </div>`;
}

/** The ratings there is something to show for, with where each stands: [{ kind, name, series, last, change }]. */
function ratingRows(d, now, extra = []) {
  const own = RATING_KINDS.map(([kind, name]) => ({ kind, name, series: ratingSeries(d, kind) }));
  // Ratings brought over from Chess.com or Lichess (js/importer.js) come after the app's own.
  return [...own, ...extra].filter((r) => r.series.length)
    .map((r) => ({ ...r, last: r.series.at(-1).v, change: ratingChange(r.series, now, 30) }));
}

function ratingChart(W, row, goal, now) {
  const today = new Date(now).setHours(12, 0, 0, 0);
  const first = row.series[0].t;
  let start = Math.max(Math.min(first, today - (MIN_DAYS - 1) * DAY), today - (SHOWN_DAYS - 1) * DAY);
  let shown = row.series.filter((p) => p.t >= start);
  // Nothing that recent (imported games from a while ago): show where the line ended.
  if (!shown.length) { shown = row.series.slice(-30); start = shown[0].t; }
  const values = [...shown.map((p) => p.v), ...(goal ? [goal] : [])];
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = Math.max(20, (hi - lo) * 0.12);
  const points = shown.map((p) => ({ fx: (p.t - start) / (today - start), v: p.v, tip: `<b>${p.v}</b> ${dateLabel(p.t)}` }));
  const half = start + Math.round((today - start) / 2 / DAY) * DAY;
  return lineChart('rating', {
    W, points, goal, ticks: niceTicks(lo - pad, hi + pad, 4),
    labels: [{ fx: 0, text: dateLabel(start), anchor: 'start' }, ...(W > 300 ? [{ fx: (half - start) / (today - start), text: dateLabel(half) }] : []), { fx: 1, text: 'Today', anchor: 'end' }],
    label: `${row.name} rating from ${dateLabel(shown[0].t)} to today: ${shown[0].v} to ${row.last}${goal ? `, goal ${goal}` : ''}`,
  });
}

function ratingsHtml(rows, kind, goal) {
  if (!rows.length) return '<div class="card"><h3>Ratings</h3><p class="note">Your ratings show up here once you’ve chosen a puzzle rating, played a timed game, or brought your games over from Chess.com or Lichess.</p></div>';
  const row = rows.find((r) => r.kind === kind);
  const game = kind !== 'puzzle';
  const toGo = goal - row.last;
  const first = row.series[0];
  return `<div class="card">
    <h3>Ratings</h3>
    <div class="rating-tiles" role="group" aria-label="Which rating to show">${rows.map((r) => `<button class="tile ${r.kind === kind ? 'picked' : ''}" data-rating="${r.kind}" aria-pressed="${r.kind === kind}">
      <small>${r.name}</small><b>${r.last}</b><span class="was">${r.change ? `${moved(r.last, r.last - r.change.change) || '<i>no change</i>'} <i>${r.change.whole ? 'in 30 days' : `since ${dateLabel(r.change.since)}`}</i>` : '<i>no change yet</i>'}</span></button>`).join('')}</div>
    <div class="chart" data-chart="rating"></div>
    ${row.series.length < 2 ? `<p class="note">Followed since ${dateLabel(first.t)}. The line grows as you play.</p>` : ''}
    ${game ? `<p class="lead">${toGo > 0 ? `<b>${toGo} points</b> to go to your goal of ${goal}.` : `<b>Goal reached.</b> You’re at ${row.last}, and the goal was ${goal}.`}</p>
      <label class="row"><span>Goal for game ratings</span><input id="goal-input" type="number" inputmode="numeric" min="400" max="3000" step="50" value="${goal}"></label>`
    : rows.length === 1 ? '<p class="note">Timed games against the coach have ratings of their own: rapid, blitz and more. Log in under Play, then Friends, and they’re followed here too.</p>' : ''}
  </div>`;
}

function practiceCharts(panel, weeks) {
  const W = panel.querySelector('[data-chart="weeks"]').clientWidth;
  const most = Math.max(4, ...weeks.map((w) => w.puzzles));
  const under = (w) => (w.current ? 'This week' : w.label);
  const every = W / weeks.length < 52 ? 2 : 1;
  fill(panel, 'weeks', barChart('weeks', {
    W, ticks: niceTicks(0, most, 3), underEvery: every, zeros: false,
    bars: weeks.map((w) => ({ v: w.puzzles, strong: w.current, under: under(w), tip: `<b>${w.puzzles} puzzle${w.puzzles === 1 ? '' : 's'}</b> on ${w.days} day${w.days === 1 ? '' : 's'}<br>${w.current ? 'This week' : `Week of ${w.label}`}` })),
    label: `Puzzles finished each week for ${weeks.length} weeks: ${weeks.map((w) => w.puzzles).join(', ')}`,
  }));
  const tried = weeks.map((w, i) => ({ w, i })).filter(({ w }) => w.tries);
  fill(panel, 'right', tried.length ? lineChart('right', {
    W, H: 130, dots: true, ticks: [0, 50, 100], fmt: (v) => `${v}%`,
    points: tried.map(({ w, i }) => ({ fx: (i + 0.5) / weeks.length, v: w.pct, tip: `<b>${w.pct}%</b> ${w.right} of ${w.tries} right<br>${w.current ? 'This week' : `Week of ${w.label}`}` })),
    labels: weeks.map((w, i) => ({ fx: (i + 0.5) / weeks.length, text: under(w) })).filter((_, i) => i % every === (weeks.length - 1) % every),
    label: `Puzzles right first try each week: ${tried.map(({ w }) => `${w.pct}%`).join(', ')}`,
  }) : '');
}

const RESULT = { win: ['W', 'won'], loss: ['L', 'lost'], draw: ['D', 'drew'] };

function gamesChart(panel, games) {
  const el = panel.querySelector('[data-chart="games"]');
  if (!el) return;
  fill(panel, 'games', barChart('games', {
    W: el.clientWidth, tone: 'bad', ticks: niceTicks(0, Math.max(4, ...games.map((g) => g.misses)), 3),
    bars: games.map((g) => ({ v: g.misses, under: (RESULT[g.result] || RESULT.draw)[0],
      tip: `<b>${g.misses} costly move${g.misses === 1 ? '' : 's'}</b><br>You ${(RESULT[g.result] || RESULT.draw)[1]} against ${esc(g.vs)}, ${dateLabel(g.at)}` })),
    label: `Costly moves in your last ${games.length} games, oldest first: ${games.map((g) => g.misses).join(', ')}`,
  }));
}

function fill(panel, name, html) {
  const el = panel.querySelector(`[data-chart="${name}"]`);
  if (el) el.innerHTML = html;
}

// ---------- Your games: by color, time of day and opening ----------

const OPENINGS_SHOWN = 6;
const games = (n) => `${n} game${n === 1 ? '' : 's'}`;

/** One group's games as a bar: won, then drawn, then lost, with the same three numbers in words above it. */
function wdlRow(t) {
  const parts = [[t.won, 'won'], [t.drawn, 'drawn'], [t.lost, 'lost']].filter(([n]) => n);
  return `<div class="wdl-row ${t.games ? '' : 'empty'}">
    <span class="wdl-name"><b>${esc(t.name)}</b>${t.note ? `<small>${t.note}</small>` : ''}</span>
    <span class="wdl-nums">${t.games ? parts.map(([n, word]) => `${n} ${word}`).join(', ') : 'No games yet'}</span>
    <span class="wdl-bar" aria-hidden="true">${parts.map(([n, word]) => `<i class="${word}" style="flex:${n}"></i>`).join('')}</span>
    ${t.games ? `<small class="wdl-score">${games(t.games)}, ${score(t)} points out of 100</small>` : ''}
  </div>`;
}

function openingsCard(title, list) {
  const more = list.length - OPENINGS_SHOWN;
  return `<div class="card"><h3>${title}</h3>
    ${list.length ? list.slice(0, OPENINGS_SHOWN).map(wdlRow).join('') : '<p class="note">No games yet.</p>'}
    ${more > 0 ? `<p class="note">And ${more} more that you played less often.</p>` : ''}</div>`;
}

/** list: finished games, or null while they load. src: the kind of game shown, or '' for all of them. */
function playHtml(list, src) {
  const head = (side) => `<div class="report-head"><h2>Your games</h2>${side}</div>`;
  if (!list) return `${head('')}<div class="card wide"><p class="note">Counting your games…</p></div>`;
  if (!list.length) return `${head('')}<div class="card wide"><p class="note">Finish a game against the coach or a friend, and how you do by color, time of day and opening shows up here.</p></div>`;
  const kinds = [...new Set(list.map((g) => g.src || 'coach'))].filter((k) => SOURCES[k]);
  const picked = kinds.includes(src) ? src : '';
  const stats = playStats(picked ? list.filter((g) => (g.src || 'coach') === picked) : list);
  const chips = kinds.length > 1 ? `<div class="segmented play-src" role="group" aria-label="Which games to count">
    ${[['', 'All'], ...kinds.map((k) => [k, SOURCES[k]])].map(([k, name]) => `<button data-src="${k}" class="${k === picked ? 'active' : ''}" aria-pressed="${k === picked}">${name}</button>`).join('')}</div>` : '';
  return `${head(`<span>${games(stats.total)}</span>${chips}`)}
    <div class="card wide">
      ${stats.notes.length ? `<ul class="report-list">${stats.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
      : '<p class="note">Not enough games yet to say what stands out. It takes about 3 in a group.</p>'}
      <p class="wdl-key" aria-hidden="true"><i class="won"></i>Won<i class="drawn"></i>Drawn<i class="lost"></i>Lost</p>
      <p class="note">Each bar is won, drawn, lost from left to right. Points out of 100 count a win as one and a draw as half.</p>
    </div>
    <div class="card"><h3>By color</h3>${wdlRow(stats.color.w)}${wdlRow(stats.color.b)}</div>
    <div class="card"><h3>By time of day</h3>${stats.times.map(wdlRow).join('')}</div>
    ${openingsCard('Openings as White', stats.openings.w)}
    ${openingsCard('Openings as Black', stats.openings.b)}`;
}

/**
 * Draws the page. `kind` is the rating whose chart is open; returns the one that was shown.
 * play: { games: finished games or null while loading, src: which kind to count }.
 * badges: the Badges card (cardHtml in js/badges.js).
 */
export function renderProgress({ learn, state, kind, play = { games: null, src: '' }, extra = [], imported = '', badges = '', times = '', now = Date.now() }) {
  const panel = $('progress-panel');
  const d = learn.d;
  const words = summary(learn, now);
  const rows = ratingRows(d, now, extra);
  // Rapid and blitz are what the goal is about, so they come first when they're followed: where most games are played, then here.
  const first = [...extra.map((r) => r.kind).filter((k) => /:(rapid|blitz)$/.test(k)), 'rapid', 'blitz'];
  const shown = rows.find((r) => r.kind === kind)?.kind || first.find((k) => rows.some((r) => r.kind === k)) || rows[0]?.kind;
  const goal = state.settings.goal;
  const weeks = weekly(d, now);
  const games = recentGames(d);
  tips = {};
  panel.innerHTML = `
    <div class="report-head"><h2>Last 7 days</h2><span>${dateLabel(now - 6 * DAY)} to today</span></div>
    ${summaryHtml(words)}
    <div class="card">${tilesHtml(words.week, words.before)}
      <p class="note">Next to the 7 days before. “Costly moves” are the ones in your games that gave something away or missed a clear chance.</p></div>
    ${ratingsHtml(rows, shown, goal)}
    ${badges}
    <div class="card today-game"><span><b>Games from Chess.com or Lichess</b><small>${esc(imported || 'Bring your games and ratings over with your username')}</small></span>
      <button class="btn" data-act="import">Open</button></div>
    <div class="card"><h3>Puzzles finished each week</h3><div class="chart" data-chart="weeks"></div>
      <h3>Right first try</h3><div class="chart" data-chart="right"></div>
      ${weeks.some((w) => w.tries) ? '' : '<p class="note">How often you get puzzles right first try shows up here, week by week.</p>'}</div>
    ${times}
    <div class="card"><h3>Costly moves in your games</h3>
      ${games.length ? '<div class="chart" data-chart="games"></div><p class="note">One bar for each of your last games, oldest on the left. Shorter is better. W, L and D are how each one ended.</p>'
      : '<p class="note">Finish a game against the coach or a friend, and the moves that cost you are counted here, game by game.</p>'}</div>
    ${playHtml(play.games, play.src)}`;
  const row = rows.find((r) => r.kind === shown);
  if (row) fill(panel, 'rating', ratingChart(panel.querySelector('[data-chart="rating"]').clientWidth, row, shown === 'puzzle' ? 0 : goal, now));
  practiceCharts(panel, weeks);
  gamesChart(panel, games);
  return shown;
}

/** Shows what's under the finger or the pointer on a chart. Call once. */
export function bindCharts(panel) {
  const hide = (chart) => { for (const el of chart.querySelectorAll('.guide, .chart-tip')) el.hidden = true; };
  const show = (e) => {
    const chart = e.target.closest?.('.chart');
    const points = chart && tips[chart.dataset.chart];
    if (!points?.length) return;
    const box = chart.getBoundingClientRect();
    const x = e.clientX - box.left;
    const p = points.reduce((best, q) => (Math.abs(q.x - x) < Math.abs(best.x - x) ? q : best));
    const guide = chart.querySelector('.guide'), tip = chart.querySelector('.chart-tip');
    guide.setAttribute('x1', p.x); guide.setAttribute('x2', p.x);
    guide.hidden = tip.hidden = false;
    tip.innerHTML = p.html;
    // Beside the point, on whichever side has room.
    const w = tip.offsetWidth;
    tip.style.left = `${p.x + 10 + w > box.width ? Math.max(0, p.x - 10 - w) : p.x + 10}px`;
    tip.style.top = `${Math.max(0, Math.min(p.y - 14, box.height - tip.offsetHeight - 24))}px`;
  };
  panel.addEventListener('pointermove', show);
  panel.addEventListener('pointerdown', show);
  panel.addEventListener('pointerout', (e) => {
    const chart = e.target.closest?.('.chart');
    if (chart && !chart.contains(e.relatedTarget) && e.pointerType === 'mouse') hide(chart);
  });
  // A tap elsewhere puts the box away again.
  document.addEventListener('pointerdown', (e) => {
    for (const chart of panel.querySelectorAll('.chart')) if (!chart.contains(e.target)) hide(chart);
  });
}
