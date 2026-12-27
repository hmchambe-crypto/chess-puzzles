// "Games": every finished game in one list. Your own come from this device
// (ctx.gameList) and, once you're logged in, from your account. Other players'
// games come from the server, which only hands over what each player lets you
// see (supabase/migrations/20261227000000_game_history.sql), and are never
// kept on this device. Tapping a game opens it on the analysis board.

import * as online from './online.js';

const $ = (id) => document.getElementById(id);
// Nothing from the server or a saved game goes into the page unescaped.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const PAGE = 30;
const UNKNOWN = 'Someone';  // a player who keeps their games to themselves, or whose account is gone
/** Where a game was played. Kinds that aren't listed here still get a filter, under their own name. */
const SOURCES = { coach: 'Coach', friend: 'Friends', live: 'Live', chesscom: 'Chess.com', lichess: 'Lichess' };
const SPEEDS = { daily: 'Daily', bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical' };
const SEEN = [['me', 'Only me'], ['friends', 'Friends'], ['everyone', 'Everyone']];
const SEEN_NOTES = {
  me: 'Nobody else can look through your finished games.',
  friends: 'Your friends can look through your finished games against other people.',
  everyone: 'Anyone with an account who knows your username can look through your finished games against other people.',
};

const date = (at) => {
  const d = new Date(at);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
const moveCount = (g) => { const n = Math.ceil(g.moves.length / 2); return `${n} move${n === 1 ? '' : 's'}`; };

/** A game from the server, as seen from `color`'s side: the shape the device's games have. */
function fromServer(m, color = m.color) {
  const side = (c) => ({ id: c === 'w' ? m.white : m.black, name: (c === 'w' ? m.white_name : m.black_name) || UNKNOWN });
  const other = color === 'w' ? 'b' : 'w';
  return {
    id: m.id, at: new Date(m.ended).getTime(), src: m.speed === 'daily' ? 'friend' : 'live', moves: m.moves, color, speed: m.speed, tc: m.tc, rated: m.rated,
    white: side('w'), black: side('b'), vs: side(other).name,
    result: m.result === 'draw' ? 'draw' : m.result === color ? 'win' : 'loss',
  };
}

/** A list that fills up a page at a time. load(before) resolves to { games, more }. */
class Pages {
  constructor(load) { Object.assign(this, { load, games: [], more: true }); }
  async next() {
    if (!this.more) return;
    const last = this.games.at(-1);
    const { games, more } = await this.load(last ? last.at : undefined);
    this.games.push(...games);
    this.more = Boolean(more) && games.length > 0;
  }
}

export class HistoryMode {
  /** ctx also has: gameList({ src, limit, before }) lists this device's games; signedIn(), friendsList() and openFriends(). */
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.tab = 'mine';      // mine | people
    this.src = '';          // which kind of game the list is narrowed to ('' for all)
    this.sources = [];      // kinds of game on this device
    this.lists = [];        // the Pages behind the list on show
    this.player = null;     // the player whose games are open: what player_games() returned, plus `list`
    this.seen = null;       // who can see your games, once the server has said
    this.friends = [];
    this.message = '';
    this.loading = false;
    this.asked = 0;         // goes up with every load, so a late answer knows it's not wanted
    $('history-panel').addEventListener('click', (e) => this.onClick(e));
    $('history-panel').addEventListener('submit', (e) => this.onSubmit(e));
  }

  // ----- Mode hooks -----

  enter() {
    this.active = true;
    $('history-panel').hidden = false;
    this.ctx.restBoard();
    this.message = '';
    if (this.tab === 'people' && this.player) this.render();
    else this.open(this.tab);
  }

  leave() {
    this.active = false;
    this.asked++;
    $('history-panel').hidden = true;
  }

  /** A friend was added, or someone logged in or out, while the screen was open. */
  accountChanged() {
    if (this.active && !this.player) this.open(this.tab);
  }

  // ----- Data -----

  /** Runs something that waits for the server or the device, and shows what went wrong. */
  async run(fn) {
    const n = ++this.asked;
    this.loading = true;
    this.message = '';
    this.render();
    try {
      await fn(() => n === this.asked);
    } catch (err) {
      if (n === this.asked) this.message = err.message;
    }
    if (n !== this.asked) return;
    this.loading = false;
    this.render();
  }

  open(tab) {
    this.tab = tab;
    this.player = null;
    return tab === 'mine' ? this.loadMine() : this.loadPeople();
  }

  /** Your own games: the ones on this device, and the ones against people that your account keeps. */
  loadMine() {
    const src = this.src;
    const device = new Pages((before) => this.ctx.gameList({ src: src || undefined, limit: PAGE, before }));
    this.lists = [device];
    this.offline = false;
    return this.run(async (wanted) => {
      const [, all] = await Promise.all([device.next(), src ? this.ctx.gameList({ limit: 500 }) : null]);
      if (!wanted()) return;
      this.sources = [...new Set([...(all || device).games.map((g) => g.src), ...this.sources])];
      if (src && src !== 'friend' && src !== 'live') return;
      if (!(await this.ctx.signedIn()) || !wanted()) return;
      const account = new Pages(async (before) => {
        const data = await online.rpc('player_games', { player: await online.userId(), before: before ? new Date(before).toISOString() : null });
        this.seen = data.player.games_seen;
        return { games: data.games.map((m) => fromServer(m)), more: data.more };
      });
      // Without a connection the device's own list still shows.
      await account.next().then(() => { if (wanted()) this.lists.push(account); }, () => { this.offline = true; });
      if (wanted()) for (const g of account.games) if (!this.sources.includes(g.src)) this.sources.push(g.src);
    });
  }

  loadPeople() {
    this.lists = [];
    return this.run(async (wanted) => {
      this.signedIn = await this.ctx.signedIn();
      if (!this.signedIn) return;
      this.friends = await this.ctx.friendsList();
      if (this.seen) return;
      const data = await online.rpc('player_games', { player: await online.userId() });
      if (wanted()) this.seen = data.player.games_seen;
    });
  }

  openPlayer(id) {
    this.tab = 'people';
    return this.run(async (wanted) => {
      let first = null;
      const list = new Pages(async (before) => {
        const data = await online.rpc('player_games', { player: id, before: before ? new Date(before).toISOString() : null });
        first ||= data;
        return { games: data.games.map((m) => fromServer(m)), more: data.more };
      });
      await list.next();
      if (!wanted()) return;
      this.player = { ...first, list };
      this.lists = [list];
      scrollTo(0, 0);
      document.querySelector('.panel').scrollTop = 0;
    });
  }

  /**
   * The games to show, newest first. With two lists that still have more to
   * come, it stops where the shorter one ends, so nothing turns up out of order later.
   */
  shown() {
    const ends = this.lists.filter((l) => l.more && l.games.length).map((l) => l.games.at(-1).at);
    const floor = ends.length ? Math.max(...ends) : -Infinity;
    const byId = new Map();
    for (const l of this.lists) for (const g of l.games) if (g.at >= floor && !byId.has(g.id)) byId.set(g.id, g);
    return [...byId.values()].filter((g) => !this.src || this.player || g.src === this.src).sort((a, b) => b.at - a.at);
  }

  more() { return this.lists.some((l) => l.more); }

  // ----- Drawing -----

  /** One game. `whose` is the player the list belongs to, or null for your own. */
  row(g, i, whose) {
    const who = whose ? esc(whose) : 'You';
    const word = { win: whose ? `${who} won` : 'You won', loss: whose ? `${who} lost` : 'You lost', draw: 'Draw' }[g.result] || '';
    const rating = (c) => (g[c]?.rating ? ` (${esc(g[c].rating)})` : '');
    const mine = g.color === 'b' ? 'black' : 'white', theirs = g.color === 'b' ? 'white' : 'black';
    const tags = [whose ? SPEEDS[g.speed] : SOURCES[g.src] || g.src, !whose && g.src !== 'coach' && SPEEDS[g.speed], g.tc, g.opening?.name].filter(Boolean);
    return `<button class="fr-row hi-row ${esc(g.result)}" data-game="${i}">
      <b>${who}${rating(mine)} against ${esc(g.vs)}${rating(theirs)}</b>
      <small><span class="hi-result">${word}</span> · ${g.color === 'b' ? 'Black' : 'White'} · ${moveCount(g)} · ${date(g.at)}</small>
      ${tags.length ? `<small class="hi-tags">${tags.map(esc).join(' · ')}</small>` : ''}</button>`;
  }

  listHtml(whose, empty) {
    const games = (this.games = this.shown());
    if (this.loading && !games.length) return '<p class="note">Loading…</p>';
    return `${games.length ? `<div class="an-list">${games.map((g, i) => this.row(g, i, whose)).join('')}</div>` : `<p class="note">${empty}</p>`}
      ${this.more() ? `<button class="btn wide" data-do="more" ${this.loading ? 'disabled' : ''}>Show more</button>` : ''}`;
  }

  mineHtml() {
    const kinds = Object.keys(SOURCES).filter((k) => this.sources.includes(k)).concat(this.sources.filter((k) => k && !SOURCES[k]));
    const chips = kinds.length > 1
      ? `<div class="segmented hi-kinds" role="group" aria-label="Which games">${[['', 'All'], ...kinds.map((k) => [k, SOURCES[k] || k])]
        .map(([k, label]) => `<button data-src="${esc(k)}" class="${k === this.src ? 'active' : ''}">${esc(label)}</button>`).join('')}</div>` : '';
    return `<div class="card"><h3>Your games</h3>${chips}
      ${this.listHtml(null, this.src ? 'No games of this kind yet.' : 'Finish a game with the coach or a friend and it shows up here.')}
      ${this.offline ? '<p class="note">Can’t reach the game server, so these are only the games kept on this device.</p>' : ''}
      <p class="note">Tap a game to go through it move by move. Games against the coach are kept on this device only.</p></div>`;
  }

  peopleHtml() {
    if (!online.available) return '<div class="card"><p class="note">Other players’ games aren’t available in this copy of the app.</p></div>';
    if (this.loading && this.signedIn === undefined) return '<div class="card"><p class="note">Loading…</p></div>';
    if (!this.signedIn) {
      return `<div class="card"><h3>Other players</h3><p class="note">Log in to look through your friends’ finished games.</p>
        <button class="btn primary wide" data-do="login">Log in on the Friends screen</button></div>`;
    }
    const friends = this.friends;
    return `<div class="card"><h3>Your friends</h3>
        ${friends.length ? `<div class="an-list">${friends.map((f) => `<button class="fr-row" data-player="${esc(f.id)}"><b>${esc(f.username)}</b>
          <small>${f.ratings?.daily ? `Daily rating ${esc(f.ratings.daily.rating)}` : 'See their games'}</small></button>`).join('')}</div>`
        : '<p class="note">Add a friend on the Friends screen and they show up here.</p>'}
      </div>
      <form class="card" data-form="find"><h3>Find a player</h3>
        <div class="fr-inline"><input class="field" id="hi-name" aria-label="Their username" placeholder="Their username" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16" required>
        <button class="btn primary">Find</button></div>
        <p class="note">You can see someone’s games if you’re friends, or if they show them to everyone.</p>
      </form>
      ${this.seen ? `<div class="card"><h3>Who can see your games</h3>
        <div class="segmented" role="group" aria-label="Who can see your games">${SEEN.map(([v, label]) => `<button data-seen="${v}" class="${v === this.seen ? 'active' : ''}">${label}</button>`).join('')}</div>
        <p class="note">${SEEN_NOTES[this.seen]} Games still being played are never shown, and neither are games against the coach.</p></div>` : ''}`;
  }

  playerHtml() {
    const p = this.player, name = p.player.username;
    const ratings = Object.entries(SPEEDS).filter(([k]) => p.player.ratings?.[k]).map(([k, label]) => `<div><small>${label}</small><b>${esc(p.player.ratings[k].rating)}</b></div>`).join('');
    const r = p.record;
    const played = r && r.wins + r.losses + r.draws;
    return `<button class="btn wide" data-do="back">◀ All players</button>
      <div class="card"><h3>${esc(name)}${p.friend ? ' · friend' : ''}</h3>
        ${ratings ? `<div class="fr-ratings hi-ratings">${ratings}</div>` : ''}
        ${r ? `<p class="hi-record">${played ? `You against ${esc(name)}: <b class="won">${r.wins} won</b>, <b class="lost">${r.losses} lost</b>, <b>${r.draws} drawn</b>` : `You haven’t finished a game against ${esc(name)} yet.`}</p>` : ''}
      </div>
      <div class="card"><h3>${esc(name)}’s games</h3>
        ${p.allowed ? this.listHtml(name, `${esc(name)} hasn’t finished a game against another player yet.`)
        : `<p class="note">${esc(name)}’s games aren’t shown to you. ${p.friend ? 'They keep them to themselves.' : 'They may only show them to friends.'}</p>`}
      </div>`;
  }

  render() {
    if (!this.active) return;
    this.ctx.setStatus('Games', this.player ? `${this.player.player.username}’s finished games` : this.tab === 'mine' ? 'Every game you’ve finished.' : 'Look through other players’ finished games.', '');
    const body = this.tab === 'mine' ? this.mineHtml() : this.player ? this.playerHtml() : this.peopleHtml();
    $('history-panel').innerHTML = `
      <div class="segmented" role="group" aria-label="Whose games">
        <button data-tab="mine" class="${this.tab === 'mine' ? 'active' : ''}">My games</button>
        <button data-tab="people" class="${this.tab === 'people' ? 'active' : ''}">Other players</button>
      </div>
      ${this.message ? `<p class="fr-message" role="status">${esc(this.message)}</p>` : ''}
      ${body}`;
  }

  // ----- Taps -----

  onClick(e) {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    const d = btn.dataset;
    if (d.tab) { if (d.tab !== this.tab || this.player) this.open(d.tab); return; }
    if (d.src !== undefined) { this.src = d.src; this.loadMine(); return; }
    if (d.player) { this.openPlayer(d.player); return; }
    if (d.seen) { this.setSeen(d.seen); return; }
    if (d.game !== undefined) { this.openGame(this.games[d.game]); return; }
    if (d.do === 'back') this.open('people');
    else if (d.do === 'login') this.ctx.openFriends();
    else if (d.do === 'more') this.run(() => Promise.all(this.lists.map((l) => l.next())));
  }

  onSubmit(e) {
    e.preventDefault();
    if (e.target.dataset.form !== 'find') return;
    const name = $('hi-name').value.trim();
    if (!name) return;
    this.run(async (wanted) => {
      const found = await online.rpc('find_player', { name });
      if (!wanted()) return;
      if (!found) throw new Error(`Nobody is called “${name}”.`);
      // Started from inside run(), so it takes over from here.
      setTimeout(() => this.openPlayer(found.id));
    });
  }

  setSeen(who) {
    if (who === this.seen) return;
    this.run(async () => {
      await online.rpc('set_games_seen', { who });
      this.seen = who;
    });
  }

  openGame(g) {
    if (!g) return;
    const whose = this.player?.player.username;
    if (!whose) return this.ctx.analyze({ ...g, title: `You against ${g.vs}`, me: g.color });
    // Someone else's game: nobody in it is "you", and it teaches nothing about your own play, so it opens like a pasted one.
    this.ctx.analyze({ title: `${g.white.name} against ${g.black.name}`, moves: g.moves, flip: g.color === 'b' });
  }
}
