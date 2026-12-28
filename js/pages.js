// The pages that aren't a board to play on: Today, Practice and My sky.
// They only draw; what the buttons do is in js/app.js (see `act` there).

import { GROUPS, SKILLS, skill } from './skills.js';
import { LEVEL_MAX } from './learn.js';
import { parts, isDone } from './session.js';
import { lessonText } from './games.js';
import { FOCUS_OPTIONS, countForFocus } from './puzzles.js';
import { fillWatch } from './videos.js';
import { dailyPuzzle, dailyResult, dailyStreak, dailyWeek, dayName, todayKey, RESULT_WORDS } from './daily.js';
import { SPEED_KINDS, speedBest } from './speed.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const levelText = (level) => (level ? `${level} of ${LEVEL_MAX}` : 'Not started');

const STAR = 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.3 1.7 9.3l7.2-.9z';
const star = (cls = '') => `<svg class="star ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg>`;

/** Five small stars showing a level, for lists. */
const levelStars = (level) => `<span class="lv-stars" aria-hidden="true">${Array.from({ length: LEVEL_MAX }, (_, i) => star(i < level ? 'on' : '')).join('')}</span>`;

// ---------- Today ----------

const DAY_WORDS = { done: 'practiced', rest: 'rest day', missed: 'skipped', today: 'today', ahead: 'still to come' };

export function weekHtml(learn) {
  const streak = learn.streak();
  const marks = { done: star('on'), today: star(), rest: '<i class="rest">–</i>', missed: '<i class="gap"></i>', ahead: '<i class="gap"></i>' };
  return `<div class="week">${learn.week().map((d) => `<div class="${d.state}" aria-label="${d.label}: ${DAY_WORDS[d.state]}">${marks[d.state]}<small>${d.label}</small></div>`).join('')}</div>
    <p class="note">${streak ? `<b>${streak} day${streak === 1 ? '' : 's'} in a row.</b> One puzzle a day keeps it going, and two rest days a week don’t break it.` : 'Finish one puzzle to start a streak. You get two rest days a week.'}</p>`;
}

/**
 * The daily puzzle: today's, and the last seven days to catch up on.
 * A filled star is solved on the first try, a ring is solved with help or after a miss, and a dot hasn't been played.
 */
export function dailyHtml(learn) {
  if (!dailyPuzzle()) return '';
  const result = dailyResult(learn)?.r;
  const days = dailyStreak(learn);
  const mark = (r) => (r === 'win' ? star('on') : r ? '<i class="rest">✓</i>' : '<i class="gap"></i>');
  const words = (d) => `${dayName(d.date)}${d.today ? ', today' : ''}: ${d.result ? RESULT_WORDS[d.result].toLowerCase() : 'not played'}`;
  return `<div class="card daily">
    <div class="today-game"><span><b>Daily puzzle</b><small>${result ? `${RESULT_WORDS[result]}.` : `${dayName(todayKey())}’s puzzle, the same for everyone.`}${days > 1 ? ` ${days} days in a row.` : ''}</small></span>
      <button class="btn ${result ? '' : 'primary'}" data-act="daily">${result ? 'Look again' : 'Play'}</button></div>
    <div class="week daily-week">${dailyWeek(learn).map((d) => `<button class="${d.today ? 'today' : ''}" data-act="daily" data-id="${d.date}" aria-label="${words(d)}">${mark(d.result)}<small>${d.label}</small></button>`).join('')}</div>
    <p class="note">Monday’s is the easiest, and they get harder until Sunday. Tap a day you missed to catch up.</p>
  </div>`;
}

/** Puzzles against the clock (js/speed.js), with the best score of each kind. */
function speedHtml(learn) {
  return `<div class="card"><h3>Against the clock</h3>
    ${SPEED_KINDS.map((k) => {
      const best = speedBest(learn, k.id);
      return `<button class="skill-row" data-act="speed" data-id="${k.id}"><span><b>${k.name}</b><small>${k.blurb}</small></span>
        <span class="lv"><small>${best ? `Best ${best}` : 'Not played'}</small></span></button>`;
    }).join('')}
    <p class="note">As many puzzles as you can, each a little harder than the last. Three misses end the run.</p></div>`;
}

/** games: cards for games waiting for a move, [{ title, note, act, id }]. */
export function renderToday({ session, learn, games }) {
  const list = parts(session, learn);
  const done = isDone(session);
  const { i, right } = session.data;
  let current = false;
  $('today-panel').innerHTML = `
    <div class="card today-list">
      ${list.map((p, n) => {
        const finished = p.done >= p.count;
        const now = !finished && !current && (current = true);
        const note = p.done && !finished ? `${p.count - p.done} left` : p.note;
        return `<div class="today-part ${finished ? 'finished' : now ? 'now' : ''}">
          <span class="step-num">${finished ? '✓' : n + 1}</span>
          <span><b>${esc(p.title)}</b><small>${esc(finished ? 'Done' : note)}</small></span>
          <span class="mins">${finished ? '' : `${p.minutes} min`}</span></div>`;
      }).join('')}
    </div>
    ${done
      ? `<div class="card"><h3>Done for today</h3><p class="lead">You got ${right} of ${i} right.</p>
          <button class="btn primary wide" data-act="free">Keep going</button></div>`
      : `<button class="btn primary wide" data-act="today">${i ? 'Carry on' : 'Start'}</button>`}
    ${dailyHtml(learn)}
    ${games.map((g) => `<div class="card today-game"><span><b>${esc(g.title)}</b><small>${esc(g.note)}</small></span>
      <button class="btn" data-act="${g.act}" data-id="${esc(g.id || '')}">Open</button></div>`).join('')}
    <div class="card">${weekHtml(learn)}</div>`;
}

// ---------- Practice ----------

const FROM_GAMES = {
  safe: (n) => `Moves that gave something away: ${n}`,
  threat: (n) => `Overlooked ${times(n)} in your games`,
  trade: (n) => `Trades that lost points: ${n}`,
};

function weakLine(w) {
  if (!w.games) return `Missed ${times(w.puzzles)} in practice`;
  return FROM_GAMES[w.id]?.(w.games) || `Chances you had in games and missed: ${w.games}`;
}

/** What someone new should work on, before there's anything to go by. */
const START_WITH = ['loose', 'safe', 'mate1'];

export function weakList(learn) {
  const found = learn.weakSpots().slice(0, 5);
  return found.length ? found : START_WITH.map((id) => ({ id, score: 0, games: 0, puzzles: 0, example: null, start: true }));
}

/** `shown` is the weak spot that is open; `note` is a line about the session that just ended. */
/** How deep the look-ahead record is, for the pages that link to the game. */
const aheadNote = (learn) => (learn.ahead.best ? `Your record: ${learn.ahead.best} move${learn.ahead.best === 1 ? '' : 's'} ahead` : 'Checkmates on a board that doesn’t move');

export function renderPractice({ learn, state, shown, note, studying, openings, basics, endgames }) {
  const list = weakList(learn);
  const most = Math.max(4, ...list.map((w) => w.score));
  const due = learn.comebacks().length;
  const card = (w, i) => {
    const s = skill(w.id);
    const open = w.id === shown;
    const bars = Math.max(1, Math.round((w.score / most) * 8));
    const e = w.example;
    return `<div class="card weak ${open ? 'open' : ''}">
      <button class="weak-head" data-act="weak" data-id="${w.id}" aria-expanded="${open}">
        <span class="step-num">${i + 1}</span>
        <span><b>${s.name}</b><small>${w.start ? s.what : weakLine(w)}</small>
        ${w.start ? '' : `<span class="bars" aria-hidden="true">${Array.from({ length: 8 }, (_, n) => `<i class="${n < bars ? 'on' : ''}"></i>`).join('')}</span>`}</span>
      </button>
      ${open ? `<div class="weak-body">
        ${e ? exampleHtml(e, learn) : ''}
        <p class="note">${s.tip}</p>
        <button class="btn primary wide" data-act="skill" data-id="${w.id}">${s.kind === 'drill' ? 'Practice with 6 questions' : `Practice ${s.name.replace(/^(Mate|Back)/, (w) => w.toLowerCase()).replace(/^[A-Z]/, (c) => c.toLowerCase())}`}</button>
        <div class="watch" data-skill="${w.id}"></div>
      </div>` : ''}
    </div>`;
  };
  $('practice-panel').innerHTML = `
    ${note ? `<div class="card result"><b>${esc(note.title)}</b><span>${esc(note.text)}</span>
      ${note.again ? `<button class="btn" data-act="skill" data-id="${note.again}">Do ${skill(note.again).kind === 'squares' ? 'another round' : '6 more'}</button>` : ''}</div>` : ''}
    ${studying ? `<p class="note" id="studying">${studying}</p>` : ''}
    <div class="card today-game"><span><b>Openings</b><small>${esc(openings)}</small></span><button class="btn" data-act="openings">Open</button></div>
    <div class="card today-game"><span><b>Chess basics</b><small>${esc(basics)}</small></span><button class="btn" data-act="basics">Open</button></div>
    <div class="card today-game"><span><b>Endgames</b><small>${esc(endgames)}</small></span><button class="btn" data-act="endgames">Open</button></div>
    ${list.map(card).join('')}
    ${list[0].start ? '<p class="note">Play a game or solve some puzzles, and what costs you the most shows up here.</p>' : ''}
    ${ownHtml(learn)}
    ${comebackHtml(learn, due)}
    <div class="card">
      <h3>Puzzles at your level</h3>
      <label class="row"><span>Focus on</span><select id="focus-select">${FOCUS_OPTIONS.map(([id, label]) => {
        const n = countForFocus(id);
        return `<option value="${id}" ${id === state.settings.focus ? 'selected' : ''} ${n ? '' : 'disabled'}>${label} (${n})</option>`;
      }).join('')}</select></label>
      <button class="btn wide" data-act="free">Play puzzles</button>
    </div>
    ${dailyHtml(learn)}
    ${speedHtml(learn)}
    <div class="card"><h3>Mini games</h3>
      <button class="skill-row" data-act="ahead"><span><b>Look ahead</b><small>${aheadNote(learn)}</small></span><span class="lv"><small>Step ${learn.ahead.step}</small></span></button>
      <button class="skill-row" data-act="squares"><span><b>Squares trainer</b><small>Find and name squares on the board</small></span></button>
    </div>
    ${GROUPS.map((g) => `<div class="card"><h3>${g.name}</h3>
      ${g.skills.map((s) => `<button class="skill-row" data-act="skill" data-id="${s.id}"><span><b>${s.name}</b><small>${s.what}</small></span>
        <span class="lv">${levelStars(learn.level(s.id))}<small>${levelText(learn.level(s.id))}</small></span></button>`).join('')}
      ${g.id === 'board' ? '<button class="btn wide" data-act="squares">Open the squares trainer</button>' : ''}</div>`).join('')}`;
  fillWatch($('practice-panel'));
}

const puzzles = (n) => `${n} puzzle${n === 1 ? '' : 's'}`;

/** The puzzles the coach made from the player's own games. */
function ownHtml(learn) {
  const list = learn.fromGames();
  if (!list.length) {
    return `<div class="card"><h3>From your games</h3>
      <p class="note">After a game with the coach or a friend, the coach turns the chances you missed and the moves that cost you into puzzles. For a game played somewhere else, paste it under Play, Analyze.</p></div>`;
  }
  const due = list.filter((b) => !b.done && b.due <= Date.now()).length;
  const row = (b) => {
    const { own, skill: s, id } = b.p;
    const { title } = lessonText({ kind: own.kind, s, ply: own.ply, played: own.played }, skill(s).name);
    const when = b.done ? 'Learned' : learn.comesBack(id).replace(/^./, (c) => c.toUpperCase());
    return `<button class="skill-row" data-act="own" data-id="${esc(id)}"><span><b>${esc(title)}</b><small>Move ${Math.floor(own.ply / 2) + 1} against ${esc(own.vs)}</small></span>
      <span class="lv"><small class="${b.done ? 'learned' : ''}">${when}</small></span></button>`;
  };
  return `<div class="card"><h3>From your games</h3>
    <p class="lead">The coach has made ${puzzles(list.length)} from your games.${due ? ` ${due === list.length ? (due === 1 ? 'It’s' : 'They’re all') : due} ready to play now.` : ''}</p>
    <button class="btn ${due ? 'primary' : ''} wide" data-act="owns">${due ? `Play ${due === 1 ? 'it' : `the ${Math.min(10, due)} that are ready`}` : 'Play them again'}</button>
    <details class="own-list"><summary>See ${list.length === 1 ? 'it' : `all ${list.length}`}</summary>${list.slice(0, 40).map(row).join('')}</details></div>`;
}

/** When missed puzzles come back. */
function comebackHtml(learn, due) {
  const s = learn.schedule();
  if (!Object.values(s).some(Boolean)) return '';
  const cell = (n, label, cls = '') => `<div class="${cls}"><strong>${n}</strong><span class="stat-label">${label}</span></div>`;
  return `<div class="card"><h3>Comebacks</h3>
    <div class="summary due">${cell(s.today, 'Today', s.today ? 'now' : '')}${cell(s.tomorrow, 'Tomorrow')}${cell(s.week, 'This week')}${cell(s.later, 'Later')}${cell(s.learned, 'Learned', 'learned')}</div>
    <p class="note">A puzzle you miss comes back after 1, 3, 7 and 21 days. Solve it each time and it’s learned.</p>
    ${due ? `<button class="btn wide" data-act="comebacks">Try the ${puzzles(Math.min(10, due))} for today</button>` : ''}</div>`;
}

function exampleHtml(e, learn) {
  const { title, text } = lessonText(e, skill(e.s).name);
  const ready = e.puzzle && learn.d.back[e.puzzle]?.p;
  return `<div class="example"><small>From your game against ${esc(e.vs)}</small><b>${title}</b><span>${esc(text)}</span>
    ${ready ? `<button class="btn wide" data-act="own" data-id="${esc(e.puzzle)}">Try that move again</button>` : ''}</div>`;
}

// ---------- After a game ----------

/**
 * The lesson from a finished game. progress is 0 to 1 while the engine is still looking, or null.
 * opening: a note on the opening that was played (see leftLineHtml in js/opening-mode.js).
 */
export function lessonHtml({ found, progress, opening = '' }) {
  return gameLesson({ found, progress }) + opening;
}

function gameLesson({ found, progress }) {
  if (progress !== null) return `<h3>Lesson from this game</h3><p class="lead">Looking through your moves…</p><progress max="1" value="${progress}"></progress>`;
  if (!found) return '';
  const m = found.lesson;
  if (!m) return '<h3>Lesson from this game</h3><p class="lead">Clean game! No big chances missed, and nothing given away.</p>';
  const { title, text } = lessonText(m, skill(m.s).name);
  const more = found.puzzles - (m.puzzle ? 1 : 0);
  return `<h3>Lesson from this game</h3><b class="lesson-title">${title}</b><p class="lead">${esc(text)}</p>
    ${m.puzzle ? `<button class="btn primary wide" data-lesson="${esc(m.puzzle)}">Try that move again</button>` : `<p class="note">${skill(m.s).tip}</p>`}
    ${more > 0 ? `<p class="note">${more} more moment${more === 1 ? '' : 's'} from this game will come up in your puzzles.</p>` : ''}`;
}

// ---------- My sky ----------

/** Where each star sits in its group's patch of sky, in percent. Neighbors zigzag so their names have room. */
const PLACES = {
  mates: [[11, 50], [30, 14], [50, 48], [70, 16], [89, 50]],
  win: [[11, 46], [27, 14], [42, 50], [58, 14], [73, 48], [88, 16]],
  safety: [[18, 18], [50, 50], [82, 18]],
  board: [[13, 16], [38, 50], [63, 18], [88, 50]],
};

/** Where the stars of the openings being learned sit, by how many there are. */
const openingPlaces = (n) => Array.from({ length: n }, (_, i) => [n === 1 ? 50 : 12 + (76 * i) / (n - 1), i % 2 ? 14 : 48]);

/** openings: the ones being learned, [{ id, name, level, text, due }] (see forSky in js/opening-mode.js). */
function openingsSky(openings) {
  if (!openings.length) {
    return `<div class="card today-game"><span><b>Openings</b><small>Pick an opening to learn, and it gets a star here.</small></span>
      <button class="btn" data-act="openings">Open</button></div>`;
  }
  const at = openingPlaces(openings.length);
  return `<div class="sky-map sky-openings"><section class="sky-group"><h2>Openings</h2><div class="sky-patch">
    <svg class="sky-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${at.slice(1).map(([x, y], i) =>
      `<line x1="${at[i][0]}" y1="${at[i][1] + 7}" x2="${x}" y2="${y + 7}" class="${openings[i].level && openings[i + 1].level ? 'lit' : ''}"/>`).join('')}</svg>
    ${openings.map((o, i) => `<button class="sky-star l${o.level} ${o.due ? 'fading' : ''}" style="left:${at[i][0]}%;top:${at[i][1]}%" data-act="opening" data-id="${o.id}">
      <span class="halo">${star()}</span><b>${esc(o.name)}</b><small>${o.due ? `${o.due} to play again` : esc(o.text)}</small></button>`).join('')}</div></section></div>`;
}

export function renderSky({ learn, shown, openings }) {
  const known = SKILLS.reduce((n, s) => n + learn.level(s.id), 0);
  $('sky-panel').innerHTML = `
    <div class="sky-map">${GROUPS.map((g) => {
      const at = PLACES[g.id];
      const levels = g.skills.map((s) => learn.level(s.id));
      return `<section class="sky-group"><h2>${g.name}</h2><div class="sky-patch">
        <svg class="sky-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${at.slice(1).map(([x, y], i) =>
          `<line x1="${at[i][0]}" y1="${at[i][1] + 7}" x2="${x}" y2="${y + 7}" class="${levels[i] && levels[i + 1] ? 'lit' : ''}"/>`).join('')}</svg>
        ${g.skills.map((s, i) => {
          const level = levels[i], fading = learn.fading(s.id);
          return `<button class="sky-star l${level} ${fading ? 'fading' : ''} ${s.id === shown ? 'picked' : ''}" style="left:${at[i][0]}%;top:${at[i][1]}%" data-act="star" data-id="${s.id}">
            <span class="halo">${star()}</span><b>${s.name}</b><small>${fading ? 'Fading: review' : levelText(level)}</small></button>`;
        }).join('')}</div></section>`;
    }).join('')}</div>
    <div class="card sky-card" id="sky-card">${skyCard(learn, shown)}</div>
    ${openingsSky(openings)}
    <div class="card today-game"><span><b>Look ahead</b><small>${learn.ahead.best ? `You can see ${learn.ahead.best} move${learn.ahead.best === 1 ? '' : 's'} ahead. That’s your record.` : 'See how many moves ahead you can find a checkmate.'}</small></span>
      <button class="btn" data-act="ahead">Play</button></div>
    <p class="note sky-note">${known} of ${SKILLS.length * LEVEL_MAX} stars lit. Right answers light a star, and it fades if you leave it alone for a while. A quick review brings it back.</p>`;
  fillWatch($('sky-panel'));
}

function skyCard(learn, shown) {
  const pick = shown ? { id: shown, fading: learn.fading(shown) } : learn.suggestion();
  const s = skill(pick.id);
  const lead = pick.fading ? `You haven’t practiced this for ${pick.fading} days. A few right answers bring it back.`
    : shown ? s.tip : pick.weak ? 'This has cost you the most lately.' : 'A good one to work on next.';
  return `<div><b>${pick.fading ? 'Fading: ' : ''}${s.name}</b><span>${s.what}. ${levelText(learn.level(s.id))}.</span><span class="muted">${lead}</span></div>
    <button class="btn primary" data-act="skill" data-id="${s.id}">Practice</button>
    <div class="watch" data-skill="${s.id}"></div>`;
}

// ---------- Level up ----------

let toastTimer = null;

/** A short note when a skill goes up a level, with more of a show at the top level. */
export function celebrate(id, level) {
  const el = $('toast');
  const top = level >= LEVEL_MAX;
  el.className = `toast ${top ? 'top' : ''}`;
  el.innerHTML = `${top ? `<span class="burst" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i style="--a:${i * 36}deg"></i>`).join('')}</span>` : ''}
    ${star('on')}<span><b>${skill(id).name}</b><small>${level} of ${LEVEL_MAX}. ${top ? 'This star is fully lit!' : 'Your star got brighter.'}</small></span>`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, top ? 4000 : 2600);
}
