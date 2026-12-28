// The page for bringing games over from Chess.com or Lichess: type a username,
// watch them arrive, and see what came. The fetching is in js/importer.js and
// the games live in js/game-store.js. What's known about each account is kept
// in state.imports, small enough for settings: { chesscom: { who, at, …summary } }.

import { SITES, SPEEDS, ImportError, cleanUser, importGames, summarize } from './importer.js';
import * as gameStore from './game-store.js';
import { SitePuzzlesCard } from './site-puzzles-card.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const many = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const date = (t, year = true) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

const STUDY_AT_ONCE = 5;   // games handed to the coach at a time
const SHOWN = 8;           // latest games listed
const MIN_PLIES = 8;       // shorter games have nothing to learn from (see js/games.js)

const NOT_HERE = {
  chesscom: 'Chess.com doesn’t hand out your lessons, friends, messages, its own game reviews or games against its bots. Your puzzle times come over from a screen recording you make yourself (see above).',
  lichess: 'Lichess doesn’t hand out your puzzle history, friends or private studies without logging in there.',
};

export class ImportPage {
  /**
   * ctx: { state, save, study(game): hand a game to the coach, studied(id): its summary or undefined,
   *        waiting(id), analyze(game), openGames: shows every game (or not set), changed(): imports changed }
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.site = 'chesscom';
    this.run = null;      // the import going on: { site, user, done, total, found, skipped, note, stop }
    this.message = null;  // { tone: 'good' | 'bad', text }
    this.latest = [];     // the newest games, for the list
    this.confirm = null;  // the site whose games are about to be removed
    this.usable = true;
    this.puzzles = new SitePuzzlesCard();   // Chess.com puzzle times, from the player's own recording
    $('import-panel').addEventListener('click', (e) => this.onClick(e));
    $('import-panel').addEventListener('submit', (e) => { e.preventDefault(); this.start(); });
  }

  get imports() { return (this.ctx.state.imports ||= {}); }

  async enter() {
    $('import-panel').hidden = false;
    this.ctx.setStatus('Bring your games over', '', '');
    this.usable = await gameStore.available();
    if (!Object.keys(this.imports).includes(this.site)) this.site = Object.keys(this.imports)[0] || this.site;
    this.render();
    this.loadLatest();
  }

  leave() { $('import-panel').hidden = true; }

  async loadLatest() {
    if (!this.usable) return;
    const all = await gameStore.listGames({ limit: 400 }).catch(() => []);
    this.latest = all.filter((g) => SITES[g.src]);
    if (!$('import-panel').hidden) this.render();
  }

  // ---------- Importing ----------

  async start(site = this.site, user = $('import-user')?.value) {
    if (this.run) return;
    const known = this.imports[site];
    const name = cleanUser(user);
    if (!name) { this.message = { tone: 'bad', text: 'That doesn’t look like a username. Use the name on your profile page, without spaces.' }; return this.render(); }
    // The same account again only needs the games since last time.
    const topUp = known && known.who.toLowerCase() === name.toLowerCase();
    if (known && !topUp) await gameStore.removeGames({ src: site });
    const abort = new AbortController();
    const run = (this.run = { site, user: name, done: 0, total: 0, found: 0, skipped: 0, note: '', stop: () => abort.abort() });
    this.message = null;
    this.render();
    let who = name, failed = null;
    try {
      ({ who } = await importGames({
        site, user: name, since: topUp ? known.last || 0 : 0, signal: abort.signal,
        onGames: (list) => gameStore.putGames(list),
        onProgress: (p) => { Object.assign(run, p); this.renderRun(); },
      }));
    } catch (err) {
      if (err.name !== 'AbortError') failed = err instanceof ImportError ? err.message : 'Something went wrong while importing. What arrived so far is kept.';
      if (!(err instanceof ImportError) && err.name !== 'AbortError') console.warn(err);
    }
    this.run = null;
    // Whatever arrived is kept, also after stopping or an error part of the way.
    const games = await gameStore.listGames({ src: site }).catch(() => []);
    who = games[0]?.who || who;
    const before = known?.count || 0;
    if (games.length) this.imports[site] = { who, at: Date.now(), ...summarize(games) };
    else delete this.imports[site];
    this.ctx.save();
    const fresh = games.length - (topUp ? before : 0);
    if (failed) this.message = { tone: 'bad', text: games.length && fresh > 0 ? `${failed} ${many(fresh, 'game')} came over before that.` : failed };
    else if (!games.length) this.message = { tone: 'bad', text: `${SITES[site].name} has no finished games of normal chess for ${who}.` };
    else if (abort.signal.aborted) this.message = { tone: 'good', text: `Stopped. ${many(games.length, 'game')} are here, the newest ones first. Import again to get the rest.` };
    else this.message = { tone: 'good', text: topUp ? (fresh > 0 ? `${many(fresh, 'new game')} came over.` : 'No new games since last time.') : `${many(games.length, 'game')} came over from ${SITES[site].name}.` };
    if (fresh > 0) await this.study(site);
    this.ctx.changed();
    await this.loadLatest();
    this.render();
  }

  /** Hands the newest games the coach hasn't seen to it, to make puzzles from. Resolves to how many. */
  async study(site) {
    const games = await gameStore.listGames({ src: site, limit: 300 }).catch(() => []);
    const next = games.filter((g) => !g.studied && g.moves.length >= MIN_PLIES).slice(0, STUDY_AT_ONCE);
    for (const g of next) this.ctx.study(g);
    await gameStore.putGames(next.map((g) => ({ ...g, studied: Date.now() })));
    return next.length;
  }

  async remove(site) {
    await gameStore.removeGames({ src: site }).catch(() => {});
    const name = this.imports[site]?.who;
    delete this.imports[site];
    this.ctx.save();
    this.confirm = null;
    this.message = { tone: 'good', text: `The games of ${name} from ${SITES[site].name} were removed from this device. Puzzles already made from them stay.` };
    this.ctx.changed();
    await this.loadLatest();
  }

  async onClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { site, go, open } = btn.dataset;
    if (btn.dataset.pick) { this.site = btn.dataset.pick; this.message = null; return this.render(); }
    if (go === 'stop') return this.run?.stop();
    if (go === 'again') return this.start(site, this.imports[site].who);
    if (go === 'ask-remove') { this.confirm = site; return this.render(); }
    if (go === 'keep') { this.confirm = null; return this.render(); }
    if (go === 'remove') return this.remove(site);
    if (go === 'all') return this.ctx.openGames();
    if (go === 'more') {
      const n = await this.study(site);
      this.message = n ? { tone: 'good', text: `The coach is going through ${many(n, 'more game')}. The puzzles show up in Practice, under “From your games”.` }
        : { tone: 'good', text: 'The coach has been through all of these games.' };
      await this.loadLatest();
      return this.render();
    }
    if (open) {
      const g = await gameStore.getGame(open);
      if (g) this.ctx.analyze(g);
    }
  }

  // ---------- Drawing ----------

  renderRun() {
    const box = $('import-run');
    const { run } = this;
    if (!box || !run) return;
    const lichess = run.site === 'lichess';
    box.querySelector('progress').value = run.total ? run.done / run.total : 0;
    box.querySelector('span').textContent = [many(run.found, 'game'), lichess ? '' : run.note, run.total && lichess ? `of about ${run.total.toLocaleString()}` : ''].filter(Boolean).join(lichess ? ' ' : ' · ');
  }

  formHtml() {
    const { site, run } = this;
    const known = this.imports[site];
    const name = SITES[site].name;
    return `<form class="card" id="import-form">
      <h3>Where are your games?</h3>
      <div class="segmented" role="group" aria-label="Which site">${Object.entries(SITES).map(([id, s]) =>
        `<button type="button" data-pick="${id}" class="${id === site ? 'active' : ''}" aria-pressed="${id === site}" ${run ? 'disabled' : ''}>${s.name}</button>`).join('')}</div>
      ${run ? `<div class="import-run" id="import-run" role="status"><progress max="1" value="0" aria-label="How far the import is"></progress>
          <span>Asking ${SITES[run.site].name}…</span></div>
          <button type="button" class="btn wide" data-go="stop">Stop</button>
          <p class="note">Keep the app open. Stopping keeps what has arrived.</p>`
      : `<div class="ai-row"><input class="field" id="import-user" aria-label="Your username on ${name}" placeholder="Your username" value="${esc(known?.who || '')}"
            autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="60" required>
          <button class="btn primary">${known ? 'Import' : 'Import games'}</button></div>
        <p class="note">No password is needed: ${name} shows finished games to anyone who knows the username. The games are saved on this device only, and the app asks ${name} directly.</p>`}
      ${this.message ? `<p class="import-msg ${this.message.tone}" role="status">${esc(this.message.text)}</p>` : ''}
    </form>`;
  }

  accountHtml(site) {
    const sum = this.imports[site];
    if (!sum) return '';
    const rows = SPEEDS.filter(([s]) => sum.record[s]).map(([s, label]) => {
      const [w, l, d] = sum.record[s];
      return `<div class="tile"><small>${label}</small><b>${sum.now[s] ?? '–'}</b>
        <span class="was"><i>${w} won, ${l} lost${d ? `, ${d} drawn` : ''}${sum.best[s] > sum.now[s] ? ` · best ${sum.best[s]}` : ''}</i></span></div>`;
    }).join('');
    const mine = this.latest.filter((g) => g.src === site);
    const left = mine.filter((g) => !g.studied && g.moves.length >= MIN_PLIES).length;
    const busy = mine.filter((g) => this.ctx.waiting(g.id)).length;
    const asking = this.confirm === site;
    return `<div class="card">
      <h3>${SITES[site].name}: ${esc(sum.who)}</h3>
      <p class="lead"><b>${many(sum.count, 'game')}</b>, from ${date(sum.first)} to ${date(sum.last)}.</p>
      <div class="tiles">${rows}</div>
      <p class="note">The number is your rating there after your latest rated game. The lines are on the Progress page.</p>
      <p class="note">${busy ? `The coach is going through ${many(busy, 'game')} to make puzzles. ` : ''}Puzzles from these games show up in Practice, under “From your games”.</p>
      ${left && !busy ? `<button class="btn wide" data-go="more" data-site="${site}">Make puzzles from ${Math.min(left, STUDY_AT_ONCE)} more game${Math.min(left, STUDY_AT_ONCE) === 1 ? '' : 's'}</button>` : ''}
      <button class="btn wide" data-go="again" data-site="${site}" ${this.run ? 'disabled' : ''}>Get new games</button>
      ${asking ? `<p class="lead">Remove all ${many(sum.count, 'game')} of ${esc(sum.who)} from this device?</p>
        <div class="actions"><button class="btn danger" data-go="remove" data-site="${site}">Remove them</button><button class="btn" data-go="keep">Keep them</button></div>`
      : `<button class="btn wide" data-go="ask-remove" data-site="${site}" ${this.run ? 'disabled' : ''}>Remove these games</button>`}
      <p class="note">Last import: ${date(sum.at, false)}.</p>
    </div>`;
  }

  latestHtml() {
    const list = this.latest.slice(0, SHOWN);
    if (!list.length) return '';
    const words = { win: 'You won', loss: 'You lost', draw: 'Draw' };
    const speed = (g) => SPEEDS.find(([s]) => s === g.speed)?.[1];
    return `<div class="card"><h3>Latest games</h3>
      <div class="an-list">${list.map((g) => `<button class="fr-row" data-open="${esc(g.id)}">
        <b>You against ${esc(g.vs)}${g[g.color === 'w' ? 'black' : 'white']?.rating ? ` (${esc(g[g.color === 'w' ? 'black' : 'white'].rating)})` : ''}</b>
        <small>${esc([words[g.result], speed(g), `${Math.ceil(g.moves.length / 2)} moves`, date(g.at), g.opening?.name].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>
      <p class="note">Tap a game to open it on the analysis board.</p>
      ${this.ctx.openGames ? '<button class="btn wide" data-go="all">See all games</button>' : ''}</div>`;
  }

  render() {
    const panel = $('import-panel');
    if (!this.usable) {
      panel.innerHTML = '<div class="card"><h3>Bring your games over</h3><p class="lead">This browser won’t let the app keep a large number of games (private windows often don’t). Open the app in a normal window and try again.</p></div>';
      return;
    }
    const typed = $('import-user')?.value;
    const focused = document.activeElement?.id === 'import-user';
    panel.innerHTML = `
      ${this.formHtml()}
      ${Object.keys(SITES).map((s) => this.accountHtml(s)).join('')}
      ${this.latestHtml()}
      <div id="site-puzzles"></div>
      <div class="card"><h3>What comes over</h3>
        <ul class="import-list">
          <li>Every finished game of normal chess: the moves, both names and ratings, the result, the time control and the date.</li>
          <li>Your rating over time for rapid, blitz, bullet and daily games, as lines on the Progress page.</li>
          <li>Puzzles the coach makes from the moves that cost you, a few games at a time.</li>
        </ul>
        <h3>What doesn’t</h3>
        <ul class="import-list">
          <li>${NOT_HERE.chesscom}</li>
          <li>${NOT_HERE.lichess}</li>
          <li>Chess960 and other variants are left out, and so are games that never got going.</li>
          <li>The games stay on this device. On another device, import them there too.</li>
        </ul></div>`;
    // Drawing again mustn't eat what's being typed.
    const field = $('import-user');
    if (field && typed !== undefined && !this.imports[this.site]) field.value = typed;
    if (field && focused) field.focus();
    this.puzzles.mount($('site-puzzles'));
    this.renderRun();
  }
}
