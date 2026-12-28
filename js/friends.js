// "Friends": games against other people, live with a chess clock or played over
// days. Log in with an emailed code, add friends, send challenges or invite
// links, and see who's ahead.

import { Chess } from './vendor/chess.js';
import { drawGame, drawPosition, tryMove, applyUci, uci, lastMove, colorName } from './chess-util.js';
import { materialHtml } from './insight.js';
import { TIME_CONTROLS, timeControl, describeControl, formatClock, lowTime, canWinOnTime } from './clock.js';
import * as online from './online.js';
import { lessonHtml } from './pages.js';
import { bookMark, openingHtml, readOpening } from './openings.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400000;
const PENDING_JOIN = 'chess-join-code';
const PENDING_GAMES = 'chess-coach-games';
const LESSON_AGE = 14 * DAY;  // finished games older than this don't get a lesson

/** Each type of game has its own rating. Daily is against friends, over days; the rest are games with a clock, live against friends or against the coach. */
const KINDS = [['daily', 'Daily'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classical']];
const KIND_NOTES = { daily: 'days for each move', bullet: '1 or 2 minutes', blitz: '3 to 5 minutes', rapid: '10 to 15 minutes', classical: '30 minutes' };
const STARTS = [[400, 'New to chess'], [700, 'Beginner'], [1000, 'Casual'], [1400, 'Club player']];

const REASONS = {
  checkmate: 'Checkmate', stalemate: 'Stalemate', material: 'Not enough pieces to checkmate',
  repetition: 'Same position three times', fifty: '50 moves without a capture or pawn move', agreed: 'You agreed to a draw',
};

// Usernames can only hold letters, numbers and _, but nothing from the server goes into the page unescaped.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const CHOICE_TIME = 3 * DAY;  // to answer when the other player runs out of time (internal.expire in supabase/migrations)
/** The sign-in buttons. The logos are each company's own mark, drawn the way their rules ask. */
const SIGN_IN = {
  google: {
    name: 'Google',
    logo: '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  },
  apple: {
    name: 'Apple',
    logo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.05 12.54c-.03-2.7 2.2-4 2.3-4.06-1.25-1.83-3.2-2.08-3.9-2.11-1.66-.17-3.24.98-4.08.98-.84 0-2.14-.96-3.52-.93-1.81.03-3.48 1.05-4.41 2.67-1.88 3.26-.48 8.09 1.35 10.74.9 1.3 1.96 2.75 3.36 2.7 1.35-.05 1.86-.87 3.49-.87 1.63 0 2.09.87 3.52.84 1.45-.03 2.37-1.32 3.26-2.62 1.03-1.5 1.45-2.96 1.48-3.03-.03-.01-2.83-1.09-2.85-4.31zM14.37 4.6c.74-.9 1.24-2.15 1.1-3.4-1.07.04-2.36.71-3.13 1.61-.69.8-1.29 2.07-1.13 3.3 1.19.09 2.41-.61 3.16-1.51z"/></svg>',
  },
};

const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
const LIVE_WAIT = 15;  // minutes a live challenge stays open (internal.live_wait in supabase/migrations)
const CLOCKS = TIME_CONTROLS.filter((t) => t.base);
/** Is this a game with a chess clock, played in one sitting? */
const isLive = (m) => Boolean(m.kind) && m.kind !== 'daily';

function timeLeft(ms) {
  if (ms <= 0) return 'no time';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  if (d) return `${days(d)}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min` : 'under a minute';
}

export class FriendsMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;     // is the Friends tab showing?
    this.view = 'loading';   // loading | error | login | code | browser | username | ratings | home | game
    this.data = null;        // what home() returned
    this.clockSkew = 0;      // server time minus this device's time
    this.openId = null;
    this.chess = new Chess();
    this.viewPly = null;     // looking at an earlier position (null = now)
    this.sending = false;    // a move is on its way
    this.busy = false;       // some other action is on its way
    this.message = '';
    this.email = '';
    this.pick = { friend: '', color: 'random', days: 3, type: 'live', tc: '10+0' };
    this.rung = new Set();   // live games and challenges this device has already brought up
    this.board = 'daily';    // which rating the leaderboard shows
    this.unwatch = null;
    if (online.available) this.bind();
  }

  // ----- Data -----

  get me() { return this.data?.me; }
  get game() { return this.data?.matches.find((m) => m.id === this.openId) || null; }
  myColor(m) { return m.white === this.me.id ? 'w' : 'b'; }
  opponent(m) { return (this.myColor(m) === 'w' ? m.black_name : m.white_name) || (m.status === 'pending' ? 'Invite link' : 'Deleted player'); }
  turnOf(m) { return m.moves.length % 2 ? 'b' : 'w'; }
  isMyTurn(m) { return m.status === 'active' && this.turnOf(m) === this.myColor(m) && !this.late(m); }
  /** Time ran out, and the other player hasn't chosen yet whether to pause the game or end it. */
  late(m) { return m.status === 'active' && !m.paused && this.left(m) < 0; }
  /** That choice is yours. */
  choosing(m) { return this.late(m) && !isLive(m) && this.turnOf(m) !== this.myColor(m); }
  needsMe(m) { return this.isMyTurn(m) || this.incoming(m) || this.choosing(m) || this.liveNow(m); }
  /** A live game that is being played right now. */
  liveNow(m) { return isLive(m) && m.status === 'active'; }
  serverNow() { return Date.now() + this.clockSkew; }
  /** What a player's clock shows in a live game, in ms. */
  clockOf(m, color) {
    const ms = color === 'w' ? m.white_ms : m.black_ms;
    if (m.status === 'finished' && m.reason === 'time' && this.turnOf(m) === color) return 0;
    if (m.status !== 'active' || this.turnOf(m) !== color) return Math.max(0, ms);
    return Math.max(0, ms - (this.serverNow() - new Date(m.turn_started)));
  }
  incoming(m) { return m.status === 'pending' && m.created_by !== this.me.id; }
  left(m) { return new Date(m.deadline) - this.serverNow(); }

  /** Loads everything again. Quiet refreshes keep what's on screen if they fail. */
  async refresh({ quiet = false } = {}) {
    const n = (this.refreshes = (this.refreshes || 0) + 1);
    try {
      if (!(await online.userId())) {
        this.data = null;
        this.stopWatching();
        this.badge();
        if (!['login', 'code', 'browser'].includes(this.view)) this.show('login');
        // A sign-in button appears once its sign-in is switched on for the project.
        online.loadProviders().then((changed) => changed && this.view === 'login' && this.show('login')).catch(() => {});
        return;
      }
      const [data, linked] = await Promise.all([online.rpc('home'), online.linked()]);
      this.linked = linked;
      if (!this.askedProviders) {
        // Which of Google and Apple can be connected to this account.
        this.askedProviders = true;
        online.loadProviders().then((changed) => changed && this.view === 'home' && this.show('home')).catch(() => {});
      }
      if (n !== this.refreshes) return;  // a newer refresh is on its way
      this.clockSkew = new Date(data.now) - Date.now();
      // A live update can be ahead of this answer: don't step a game back a move.
      for (const [i, m] of data.matches.entries()) {
        const had = this.data?.matches.find((x) => x.id === m.id);
        if (had && m.status === 'active' && had.status === 'active' && had.moves.length > m.moves.length && !this.reverting) data.matches[i] = had;
      }
      this.reverting = false;
      this.data = data;
      this.badge();
      this.syncStatue();
      this.sendLessons();
      this.ctx.ratingsLoaded();
      this.startWatching();
      if (!data.me) return this.show('username');
      this.sendCoachGames();
      if (!Object.keys(data.me.ratings).length || (quiet && this.view === 'ratings')) return this.show('ratings');
      if (await this.joinPending()) return;
      if (this.ring()) return;
      this.showData();
    } catch (err) {
      console.warn(err);
      if (quiet && this.data) return;
      this.message = err.message;
      this.show('error');
    }
  }

  showData() {
    if (this.view === 'game' && this.game) this.syncGame();
    else this.show(this.openId && this.game ? 'game' : 'home');
  }

  async startWatching() {
    if (this.unwatch) return;
    this.unwatch = () => {};
    let timer = null;
    try {
      const stop = await online.watch((change) => {
        this.patch(change?.new);
        clearTimeout(timer);
        timer = setTimeout(() => !this.sending && this.refresh({ quiet: true }), 150);
      });
      this.unwatch = () => { clearTimeout(timer); stop(); };
    } catch (err) {
      console.warn(err);  // tick() still checks every minute
      this.unwatch = null;
    }
  }

  /**
   * A live update carries the game's new row, so a move shows up without asking
   * the server again. The refresh that follows fills in the rest.
   */
  patch(row) {
    const m = row?.id && this.data?.matches.find((x) => x.id === row.id);
    if (!m || !Array.isArray(row.moves) || !isLive(m) || m.status !== 'active') return;
    if (row.moves.length < m.moves.length || (this.sending && row.moves.length === m.moves.length)) return;  // old news
    Object.assign(m, row);
    this.badge();
    if (this.view === 'game' && this.openId === m.id) this.syncGame();
  }

  /**
   * A live game that has just started, or a live challenge that has just come in,
   * is brought up wherever you are in the app: it can't wait. True if it opened one.
   */
  ring() {
    const m = this.data?.me && this.data.matches.find((x) => isLive(x) && !this.rung.has(x.id) && (this.liveNow(x) || this.incoming(x)));
    if (!m) return false;
    this.rung.add(m.id);
    if (this.openId === m.id && this.view === 'game') return false;
    if (this.active) {
      if (this.isTyping()) return false;
      this.openGame(m.id);
      return true;
    }
    return this.ctx.openLive(m.id);
  }

  stopWatching() {
    this.unwatch?.();
    this.unwatch = null;
  }

  /** How many games and requests are waiting for you, on the tab. */
  badge() {
    const n = this.me
      ? this.data.matches.filter((m) => this.needsMe(m)).length + this.data.requests.filter((r) => r.incoming).length
      : 0;
    const el = $('friends-badge');
    el.textContent = n;
    el.hidden = !n;
    $('play-badge').textContent = n;
    $('play-badge').hidden = !n;
  }

  /** Finished games go to the engine once, to find what there is to learn from them. */
  sendLessons() {
    if (!this.me) return;
    for (const m of this.data.matches) {
      if (m.status !== 'finished' || Date.now() - new Date(m.updated_at) > LESSON_AGE) continue;
      if (this.ctx.lesson(m.id).found) continue;
      const mine = this.myColor(m);
      this.ctx.gameOver({ id: m.id, moves: m.moves.slice(), color: mine, vs: this.opponent(m), result: m.result === 'draw' ? 'draw' : m.result === mine ? 'win' : 'loss' });
    }
  }

  openingsLoaded() { this.update(); }

  lessonChanged() {
    if (this.view === 'game' && this.game?.status === 'finished') this.update();
  }

  /** Finished games, for the analysis board. */
  finished() {
    if (!this.me) return [];
    return this.data.matches.filter((m) => m.status === 'finished' && m.moves.length).map((m) => this.forAnalysis(m));
  }

  forAnalysis(m) {
    const mine = this.myColor(m);
    return { id: m.id, title: `You against ${this.opponent(m)}`, moves: m.moves.slice(), color: mine, vs: this.opponent(m),
      result: m.result === 'draw' ? 'draw' : m.result === mine ? 'win' : 'loss', at: new Date(m.updated_at).getTime() };
  }

  /** Games waiting for a move, for the Today page. */
  waiting() {
    if (!this.me) return [];
    return this.data.matches.filter((m) => this.isMyTurn(m) || this.choosing(m)).map((m) => ({
      id: m.id, title: `Your move against ${this.opponent(m)}`,
      note: isLive(m) ? 'Live game, the clock is running' : m.paused ? 'Clock paused' : this.choosing(m) ? 'Their time ran out' : `${timeLeft(this.left(m))} left`,
    }));
  }

  /** Runs something the player tapped, showing a problem if there is one. */
  async run(fn) {
    if (this.busy) return;
    this.busy = true;
    this.message = '';
    $('friends-panel').classList.add('busy');
    try {
      await fn();
    } catch (err) {
      this.message = err.message;
    } finally {
      this.busy = false;
      $('friends-panel').classList.remove('busy');
      this.showMessage();
    }
  }

  showMessage() {
    const el = $('fr-message');
    el.textContent = this.message;
    el.hidden = !this.message;
  }

  // ----- Ratings -----

  /** Your rating for a type of game, or null if you aren't logged in or haven't set one. */
  rating(kind) {
    return this.me?.ratings[kind]?.rating ?? null;
  }

  /**
   * Counts a finished timed game against the coach. It's kept on this device until
   * the server has replayed it. Resolves to { rating, change, result }, { rejected } if
   * it can't be counted, or null if it has to wait.
   */
  async coachGame({ kind, coachRating, color, moves, end }) {
    if (!this.me) return null;
    const game = { id: crypto.randomUUID(), player: this.me.id, kind, coach_rating: coachRating, color, moves, end };
    this.saveCoachGames([...this.waitingGames(), game]);
    return (await this.sendCoachGames())[game.id] || null;
  }

  waitingGames() {
    try { return JSON.parse(localStorage.getItem(PENDING_GAMES)) || []; } catch { return []; }
  }

  saveCoachGames(games) {
    try { localStorage.setItem(PENDING_GAMES, JSON.stringify(games.slice(-100))); } catch { /* storage full */ }
  }

  /** Sends waiting games in order, one run at a time. Resolves to the results by game id. */
  sendCoachGames() {
    this.sendingGames = (this.sendingGames || Promise.resolve()).then(async () => {
      const done = {};
      for (const { player, ...game } of this.waitingGames()) {
        if (player !== this.me?.id) continue;  // someone else played it on this device
        try {
          done[game.id] = (await online.act('coach_game', game)).game;
        } catch (err) {
          console.warn(err);
          if (!err.rejected) break;
          done[game.id] = { rejected: true };
        }
        this.saveCoachGames(this.waitingGames().filter((g) => g.id !== game.id));
        if (done[game.id].rejected) continue;
        const r = (this.me.ratings[game.kind] ||= { wins: 0, losses: 0, draws: 0 });
        r.rating = done[game.id].rating;
        r[{ win: 'wins', loss: 'losses', draw: 'draws' }[done[game.id].result]] += 1;
      }
      return done;
    });
    return this.sendingGames;
  }

  // ----- Links into the app -----

  /** From an invite link or a notification. */
  openLink({ join, game }) {
    if (join) localStorage.setItem(PENDING_JOIN, join);
    if (game) this.openId = game;
    if (this.active && this.view !== 'login' && this.view !== 'code') this.refresh();
  }

  /** The app started again after a trip to Google's or Apple's sign-in page. */
  async finishSignIn(params) {
    this.signingIn = true;  // enter() waits for this instead of showing the login form
    this.view = 'loading';
    let done = '';
    try {
      done = await online.finishSignIn(params);
    } catch (err) {
      console.warn(err);
      this.message = err.message;
      // Someone may still be logged in from before; refresh() shows the login form only if not.
    }
    this.signingIn = false;
    await this.refresh();
    this.message ||= done || '';
    this.showMessage();
    online.keepNotifications().catch((err) => console.warn(err));
  }

  async joinPending() {
    const code = localStorage.getItem(PENDING_JOIN);
    if (!code || !this.active) return false;
    localStorage.removeItem(PENDING_JOIN);
    try {
      this.openId = (await online.act('join_invite', { code })).match;
      this.data = await online.rpc('home');
      this.show('game');
    } catch (err) {
      this.show('home');
      this.message = err.message;
      this.showMessage();
    }
    return true;
  }

  // ----- Mode hooks (the same ones the coach has) -----

  enter() {
    this.active = true;
    $('friends-panel').hidden = false;
    document.body.classList.add('coach-board');  // room for the captured pieces
    $('evalbar').hidden = true;
    this.clock = setInterval(() => this.tick(), 20000);
    this.liveClock = setInterval(() => this.liveTick(), 200);
    if (this.data?.me) this.showData();
    else this.show(['code', 'browser'].includes(this.view) ? this.view : 'loading');
    if (!['code', 'browser'].includes(this.view) && !this.signingIn) this.refresh({ quiet: true });
  }

  leave() {
    this.active = false;
    clearInterval(this.clock);
    clearInterval(this.liveClock);
    this.renderClocks();
    this.ctx.heads.show(null);
    $('friends-panel').hidden = true;
    document.body.classList.remove('coach-board', 'no-game');
  }

  /** Start-up, when another tab is showing: only fills in the number on the tab. */
  startQuietly() {
    if (online.remembered()) this.refresh({ quiet: true });
  }

  /** Keeps the clocks right, and catches up if live updates were missed. */
  tick() {
    if (document.hidden) return;
    if (this.view === 'game') this.update();
    this.ticks = (this.ticks || 0) + 1;
    if (this.data && this.ticks % 3 === 0 && !this.sending && !this.busy && !this.isTyping()) this.refresh({ quiet: true });
    // The server couldn't be reached a moment ago: keep trying, so the games come back by themselves.
    else if (this.view === 'error' && !this.data && online.remembered()) this.refresh();
  }

  /** Five times a second while the Friends tab is open: runs the clocks of a live game. */
  liveTick() {
    const g = this.view === 'game' && this.game;
    if (!g || !this.liveNow(g)) return;
    this.renderClocks();
    const now = Date.now();
    if (this.left(g) < 0) {
      // A clock has run out. The server's own clock decides; ask until it has.
      if (now - (this.claimed || 0) > 2000 && !this.sending) {
        this.claimed = now;
        this.update();
        online.act('claim_time', { match: g.id }).then(() => this.refresh({ quiet: true })).catch((err) => console.warn(err));
      }
    } else if (!document.hidden && !this.sending && !this.busy && this.turnOf(g) !== this.myColor(g) && now - (this.asked || 0) > 5000
      && now - new Date(g.turn_started) + this.clockSkew > 5000) {
      // In case a live update went missing while waiting for their move.
      this.asked = now;
      this.refresh({ quiet: true });
    }
  }

  /** The two clocks above the board, in live games. They're the same ones the coach uses. */
  renderClocks() {
    const g = this.active && this.view === 'game' && this.game;
    const on = Boolean(g) && isLive(g) && g.status !== 'pending';
    $('clocks').hidden = !on;
    $('clock-pause').hidden = on;
    document.body.classList.toggle('coach-clock', on);
    $('clock-coach').querySelector('.who').textContent = on ? this.opponent(g) : 'Coach';
    if (!on) return;
    const mine = this.myColor(g);
    const turn = g.status === 'active' ? this.turnOf(g) : null;
    const low = lowTime(timeControl(g.tc));
    for (const [id, color] of [['clock-me', mine], ['clock-coach', mine === 'w' ? 'b' : 'w']]) {
      const el = $(id);
      const ms = this.clockOf(g, color);
      const text = formatClock(ms);
      const time = el.querySelector('.time');
      if (time.textContent !== text) time.textContent = text;
      el.classList.toggle('active', color === turn);
      el.classList.toggle('low', g.status === 'active' && ms <= low);
    }
  }

  isTyping() {
    return $('friends-panel').contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
  }

  playing() {
    return this.view === 'game' && this.game?.status === 'active';
  }

  myTurn() {
    const g = this.game;
    return this.active && this.view === 'game' && !this.sending && this.viewPly === null && Boolean(g) && this.isMyTurn(g);
  }

  destsFor(sq) {
    if (!this.myTurn()) return [];
    const p = this.chess.get(sq);
    if (!p || p.color !== this.chess.turn()) return [];
    return this.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  legalMoves() {
    return this.myTurn() ? this.chess.moves({ verbose: true }) : [];
  }

  async onMove(from, to) {
    if (!this.myTurn()) return;
    const g = this.game;
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.ctx.board.askPromotion(piece.color);
      if (!promotion || !this.myTurn() || this.game?.id !== g.id) return this.active && this.redraw();
    }
    const ply = g.moves.length;
    const m = tryMove(this.chess, { from, to, promotion });
    if (!m) return this.redraw();
    this.message = '';
    this.sending = true;
    this.ctx.board.setInteractive(false);
    this.ctx.playSound(m);
    const clocks = { white_ms: g.white_ms, black_ms: g.black_ms, turn_started: g.turn_started, deadline: g.deadline };
    if (isLive(g)) {
      // Stop your clock at once; the server's answer has the exact times.
      const key = this.myColor(g) === 'w' ? 'white_ms' : 'black_ms';
      const now = this.serverNow();
      g[key] = this.clockOf(g, this.myColor(g)) + g.inc_ms;
      g.turn_started = new Date(now).toISOString();
      g.deadline = new Date(now + (key === 'white_ms' ? g.black_ms : g.white_ms)).toISOString();
    }
    g.moves = [...g.moves, uci(m)];
    this.redraw(m);
    this.update();
    try {
      await online.act('move', { match: g.id, ply, move: uci(m) });
    } catch (err) {
      this.message = err.message;
      g.moves = g.moves.slice(0, ply);
      Object.assign(g, clocks);
      this.reverting = true;
      if (this.openId === g.id) this.shownMoves = -1;  // put the piece back
    }
    this.sending = false;
    if (this.view === 'game' && this.active) this.syncGame();
    await this.refresh({ quiet: true });
  }

  onKey(e) {
    if (this.view !== 'game' || !this.game) return;
    if (e.key === 'ArrowLeft') this.showPly(this.shownPly() - 1);
    else if (e.key === 'ArrowRight') this.showPly(this.shownPly() + 1);
  }

  // ----- One game -----

  chessAt(ply) {
    const c = new Chess();
    for (const u of this.game.moves.slice(0, ply)) applyUci(c, u);
    return c;
  }

  shownPly() { return this.viewPly ?? this.game?.moves.length ?? 0; }

  openGame(id) {
    this.openId = id;
    this.message = '';
    this.show('game');
    scrollTo({ top: 0 });
    $('friends-panel').parentElement.scrollTop = 0;
  }

  /** Brings the board up to date with the server, showing a new move as it lands. */
  syncGame() {
    const g = this.game;
    const before = this.shownMoves;
    if (before !== g.moves.length || this.shownId !== g.id) {
      const oneNew = this.shownId === g.id && before === g.moves.length - 1;
      this.chess = this.chessAt(g.moves.length);
      if (this.active && this.viewPly === null) {
        const m = lastMove(this.chess);
        if (oneNew && m) this.ctx.playSound(m);
        this.redraw(oneNew ? m : undefined);
      }
    }
    if (this.active && this.shownId === g.id && this.shownStatus === 'active' && g.status === 'finished') {
      this.ctx.playEvent(g.result === 'draw' ? 'draw' : g.result === this.myColor(g) ? 'win' : 'loss', g.reason === 'checkmate' ? 1500 : 300);
    }
    this.shownId = g.id;
    this.shownMoves = g.moves.length;
    this.shownStatus = g.status;
    this.update();
  }

  redraw(move) {
    const g = this.game;
    const board = this.ctx.board;
    board.setAutoShapes([]);
    if (!g) {
      this.chess = new Chess();
      board.setOrientation('w');
      drawPosition(board, this.chess, null, { wrong: [], right: [] });
      $('mat-me').innerHTML = $('mat-coach').innerHTML = '';
      return;
    }
    const c = this.viewPly === null ? this.chess : this.chessAt(this.viewPly);
    const mine = this.myColor(g);
    board.setOrientation(mine);
    drawGame(board, c, move ?? lastMove(c), { wrong: [], right: [] });
    $('mat-me').innerHTML = materialHtml(c, mine, 'You', this.ctx.iconUrl);
    $('mat-coach').innerHTML = materialHtml(c, mine === 'w' ? 'b' : 'w', esc(this.opponent(g)), this.ctx.iconUrl);
    this.shownId = g.id;
    this.shownMoves = g.moves.length;
  }

  showPly(ply) {
    const n = this.game.moves.length;
    ply = Math.max(0, Math.min(n, ply));
    this.viewPly = ply === n ? null : ply;
    this.redraw();
    this.update();
  }

  // ----- Statue heads -----

  /** Both players' statues beside the game. */
  showHeads() {
    const g = this.view === 'game' && this.game;
    if (!g || g.status === 'pending') return this.ctx.heads.show(null);
    const color = this.myColor(g);
    const [player, statue] = color === 'w' ? [g.black, g.black_statue] : [g.white, g.white_statue];
    this.ctx.heads.show({
      id: g.id, color, chess: this.chess, moves: g.moves, undos: 0, vs: this.opponent(g), player, statue,
      turn: g.status === 'active' && !this.late(g) && !this.chess.isGameOver() ? this.turnOf(g) : null,
      result: g.status !== 'finished' ? null : g.reason === 'agreed' ? 'agreed' : g.result,
    });
  }

  /** Your account keeps your statue, so friends and your other devices show it. */
  syncStatue() {
    if (!this.me || !('statue' in this.me)) return;  // the server doesn't keep statues yet
    if (this.ctx.state.settings.statues.unsent) this.sendStatue();
    else if (this.me.statue) this.ctx.heads.fromAccount(this.me.statue);
  }

  /** Sends the one you picked. If that fails, the next refresh tries again. */
  async sendStatue() {
    if (!this.me || !('statue' in this.me)) return;
    const statue = this.ctx.heads.mine;
    try {
      await online.rpc('set_statue', { statue });
    } catch (err) {
      return console.warn(err);
    }
    if (this.ctx.heads.mine !== statue) return;  // another was picked meanwhile
    this.refreshes += 1;  // an answer that is on its way still has the old one
    this.ctx.heads.fromAccount(statue);
  }

  // ----- Drawing the panel -----

  show(view) {
    if (view === 'game' && (this.view !== 'game' || this.shownId !== this.openId)) {
      this.viewPly = null;
      this.shownStatus = null;
    }
    this.view = view;
    if (!this.active) return;
    if (view === 'game') this.chess = this.chessAt(this.game.moves.length);
    else this.openId = view === 'home' ? null : this.openId;
    document.body.classList.toggle('no-game', view !== 'game');
    if (view === 'game') this.shownStatus = this.game.status;
    this.redrawView();
    this.update();
  }

  redrawView() {
    if (this.view === 'game') this.redraw();
    else {
      this.ctx.board.setInteractive(false);
      this.ctx.board.setAutoShapes([]);
      this.ctx.board.setOrientation('w');
      drawPosition(this.ctx.board, new Chess(), null, { wrong: [], right: [] });
      $('mat-me').innerHTML = $('mat-coach').innerHTML = '';
    }
  }

  update() {
    if (!this.active) return;
    this.renderClocks();
    this.showHeads();
    if (this.view === 'game') this.ctx.board.setInteractive(this.myTurn());
    // Don't wipe out what someone is typing when a live update comes in.
    const typing = (this.isTyping() || this.view === 'ratings') && $('fr-body').dataset.view === this.view;
    if (!typing) {
      $('fr-body').innerHTML = this[`${this.view}Html`]();
      $('fr-body').dataset.view = this.view;
    }
    this.showMessage();
    const [title, sub, tone] = this.status();
    this.ctx.setStatus(title, sub, tone);
    const g = this.view === 'game' && this.game;
    const mine = g && this.myColor(g);
    this.ctx.setOpening(g ? openingHtml(g.moves, undefined, this.shownPly(), { [mine]: 'You', [mine === 'w' ? 'b' : 'w']: esc(this.opponent(g)) }) : '');
    const cur = this.view === 'game' && $('fr-body').querySelector('.current');
    if (cur) {
      // Scroll only the list: scrollIntoView would also move the page on phones.
      const list = cur.parentElement;
      const top = cur.offsetTop - list.offsetTop;
      if (top + cur.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + cur.offsetHeight - list.clientHeight;
      else if (top < list.scrollTop) list.scrollTop = top;
    }
    if (this.view === 'home') this.renderNotify();
  }

  status() {
    if (this.view === 'loading') return ['Friends', 'Loading your games…', ''];
    if (this.view === 'error') return ['Friends', '', 'bad'];
    if (this.view === 'login') {
      return localStorage.getItem(PENDING_JOIN)
        ? ['You’re invited to a game!', 'Log in or make an account to join. All you need is an email address.', 'turn']
        : ['Play against friends', 'Log in or make an account. It also saves your puzzle rating.', ''];
    }
    if (this.view === 'browser') return ['Finish in your browser', 'Your browser opened so you can sign in. Come back here when you’re done.', 'turn'];
    if (this.view === 'code') return ['Check your email', `We sent a code to ${this.email}.`, 'turn'];
    if (this.view === 'username') return ['Pick a username', 'It’s the name your friends see and add you by.', 'turn'];
    if (this.view === 'ratings') return ['Your ratings', 'Put in what you’re rated now. You enter each one once, and your games move it up and down from there.', 'turn'];
    if (this.view === 'home') {
      const n = this.data.matches.filter((m) => this.isMyTurn(m)).length;
      return n ? [`Your turn in ${n} game${n > 1 ? 's' : ''}`, `Logged in as ${this.me.username}`, 'turn'] : ['Friends', `Logged in as ${this.me.username}`, ''];
    }
    const g = this.game;
    const who = this.opponent(g);
    if (this.viewPly !== null) return ['Looking back', 'Tap a move, use the arrows, or go back to the game.', ''];
    if (g.status === 'pending' && isLive(g)) {
      return this.incoming(g) ? [`${who} wants to play live`, `${this.terms(g)} The game starts as soon as you accept.`, 'turn']
        : [`Waiting for ${g.invite_code ? 'someone to open your link' : who}`, `${this.terms(g)} Stay here: the game starts as soon as they ${g.invite_code ? 'join' : 'accept'}. The ${g.invite_code ? 'link' : 'challenge'} works for ${LIVE_WAIT} minutes.`, ''];
    }
    if (g.status === 'pending') return this.incoming(g) ? [`${who} challenged you`, this.terms(g), 'turn'] : [`Waiting for ${g.invite_code ? 'someone to open your link' : `${who} to accept`}`, this.terms(g), ''];
    if (g.status === 'finished') return this.resultText(g);
    if (isLive(g)) {
      if (this.left(g) < 0) return ['Time is up', 'Checking the clocks…', ''];
      if (this.isMyTurn(g)) return ['Your move', `${this.chess.inCheck() ? 'You are in check! ' : ''}You play ${colorName(this.myColor(g))} against ${who}.`, 'turn'];
      return [`${who}’s move`, 'Your clock keeps running if you leave the app.', ''];
    }
    if (this.sending) return ['Sending your move…', `Against ${who}`, ''];
    if (this.choosing(g)) return [`${who} ran out of time`, `Pause the game to give them longer, or end it now. If you do nothing, it ends in ${timeLeft(this.left(g) + CHOICE_TIME)}.`, 'turn'];
    if (this.late(g)) return ['Your time ran out', `${who} can pause the game or end it. If they do nothing, it ends in ${timeLeft(this.left(g) + CHOICE_TIME)}.`, 'bad'];
    if (g.paused) {
      return this.isMyTurn(g) ? ['Your move', `${this.chess.inCheck() ? 'You are in check! ' : ''}${who} paused the clock, so take your time.`, 'turn']
        : [`${who}’s move`, 'The clock is paused. It starts again once they move.', ''];
    }
    if (this.isMyTurn(g)) {
      return ['Your move', `${this.chess.inCheck() ? 'You are in check! ' : ''}You play ${colorName(this.myColor(g))} against ${who}. ${timeLeft(this.left(g))} left.`, 'turn'];
    }
    return [`${who}’s move`, `They have ${timeLeft(this.left(g))} left. You can close the app; the game is saved.`, ''];
  }

  terms(g) {
    if (isLive(g)) return `You play ${colorName(this.myColor(g))}. ${describeControl(timeControl(g.tc))}`;
    return `You play ${colorName(this.myColor(g))}, with ${days(g.days_per_move)} for each move.`;
  }

  resultText(g) {
    const who = this.opponent(g);
    const won = g.result === this.myColor(g);
    const note = g.rated ? '' : ' Not counted on the leaderboard, because it ended before both players moved.';
    if (g.result === 'draw' && g.reason === 'time') return ['Draw', `Time ran out, but the other side didn’t have enough pieces to checkmate.${note}`, ''];
    if (g.result === 'draw') return ['Draw', `${REASONS[g.reason] || ''}.${note}`, ''];
    const why = g.reason === 'time' ? (won ? `${who} ran out of time` : 'You ran out of time')
      : g.reason === 'resign' ? (won ? `${who} resigned` : 'You resigned') : REASONS[g.reason] || '';
    return [won ? 'You won!' : `${who} won`, `${why}.${note}`, won ? 'good' : 'bad'];
  }

  loadingHtml() { return ''; }

  errorHtml() { return '<button class="btn primary wide" data-do="retry">Try again</button>'; }

  loginHtml() {
    const others = online.providers();
    return `${others.length ? `<div class="card">
      ${others.map((p) => `<button class="btn wide signin" type="button" data-do="sign-in" data-id="${p}">${SIGN_IN[p].logo}<span>Continue with ${SIGN_IN[p].name}</span></button>`).join('')}
      <p class="note">Use the same email address as before and you keep your account, games and ratings.</p>
    </div>
    <p class="fr-or">or</p>` : ''}
    <form class="card" data-form="email">
      <label for="fr-email">Email address</label>
      <input class="field" id="fr-email" type="email" autocomplete="email" inputmode="email" required value="${esc(this.email)}">
      <button class="btn primary wide">Email me a code</button>
      <p class="note">There’s no password. Your email is only used to log in, and other players never see it.</p>
    </form>`;
  }

  browserHtml() {
    return `<div class="card">
      <p class="note">Nothing opened, or you closed it? Start over and try again, or use a code by email.</p>
      <button class="btn wide" type="button" data-do="other-email">Start over</button>
    </div>`;
  }

  codeHtml() {
    return `<form class="card" data-form="code">
      <label for="fr-code">Code from the email</label>
      <input class="field code" id="fr-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,12}" maxlength="12" required>
      <button class="btn primary wide">Log in</button>
      <button class="btn wide" type="button" data-do="other-email">Start over</button>
      <p class="note">It can take a minute. Check your spam folder if you don’t see it.</p>
    </form>`;
  }

  usernameHtml() {
    return `<form class="card" data-form="username">
      <label for="fr-name">Username</label>
      <input class="field" id="fr-name" autocomplete="off" autocapitalize="off" spellcheck="false" pattern="[A-Za-z0-9_]{3,16}" maxlength="16" required>
      <button class="btn primary wide">Save</button>
      <p class="note">Use 3 to 16 letters, numbers or underscores.</p>
    </form>${this.newByOther() ? `<div class="card">
      <h3>Played here before?</h3>
      <p class="note">This is a new, empty account. If you already had one, ${this.newByOther()} gave a different email address than your old login. To keep your old account: delete this new one, log in the way you used to, and connect ${this.newByOther()} under “Your account”.</p>
      <button class="btn wide" type="button" data-do="delete" data-arm="Tap again to delete">Delete this new account</button>
    </div>` : ''}`;
  }

  /** "Google" or "Apple" if this account can only be signed in to that way, which is how a second account gets made by accident. */
  newByOther() {
    const ways = this.linked || [];
    return ways.length === 1 && SIGN_IN[ways[0]] ? SIGN_IN[ways[0]].name : '';
  }

  /** Buttons to add Google or Apple to this account, and which are connected already. */
  connectHtml() {
    const ways = this.linked || [];
    const all = online.providers();
    if (!all.length) return '';
    const on = all.filter((p) => ways.includes(p)), off = all.filter((p) => !ways.includes(p));
    return `${on.length ? `<p class="note">✓ Connected: ${on.map((p) => SIGN_IN[p].name).join(' and ')}. You can sign in to this account with ${on.length > 1 ? 'either' : 'it'}.</p>` : ''}
      ${off.map((p) => `<button class="btn wide signin" type="button" data-do="connect" data-id="${p}">${SIGN_IN[p].logo}<span>Connect ${SIGN_IN[p].name}</span></button>`).join('')}
      ${off.length ? `<p class="note">Connect a login to sign in to this account with it, even if it uses a different email address. Your games, friends and ratings stay.</p>` : ''}`;
  }

  /** Types of game without a rating yet. */
  unrated() { return KINDS.filter(([k]) => this.rating(k) === null); }

  ratingsHtml() {
    const first = !Object.keys(this.me.ratings).length;
    return `<form class="card" data-form="ratings">
      <h3>Not sure? Start from</h3>
      <div class="fr-starts">${STARTS.map(([r, label]) => `<button class="btn" type="button" data-start="${r}"><b>${r}</b><small>${label}</small></button>`).join('')}</div>
      <h3>Rating for each type of game</h3>
      ${this.unrated().map(([k, label]) => `<label class="fr-rate"><span><b>${label}</b><small>${KIND_NOTES[k]}</small></span>
        <input class="field" type="number" inputmode="numeric" name="${k}" min="100" max="3200" step="1" required></label>`).join('')}
      <button class="btn primary wide">Save</button>
      ${first ? '' : '<button class="btn wide" type="button" data-do="keep-ratings">Cancel</button>'}
      <p class="note">You can’t change these later, so go with your best guess. They move faster for the first 15 games.</p>
    </form>`;
  }

  leaderboardHtml() {
    const kind = this.board;
    const table = [{ ...this.me, you: true }, ...this.data.friends].map((p) => ({ ...p, ...p.ratings[kind] })).sort((a, b) => (b.rating || 0) - (a.rating || 0));
    return `<table class="fr-table"><thead><tr><th></th><th>Player</th><th>Rating</th><th>Won</th><th>Lost</th><th>Drawn</th></tr></thead><tbody>
      ${table.map((p, i) => `<tr class="${p.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(p.username)}${p.you ? ' (you)' : ''}</td><td>${p.rating ?? '–'}</td><td>${p.wins ?? 0}</td><td>${p.losses ?? 0}</td><td>${p.draws ?? 0}</td></tr>`).join('')}
      </tbody></table>`;
  }

  gameRow(m) {
    let note;
    const what = isLive(m) ? `live, ${timeControl(m.tc).name.toLowerCase()} ${m.tc}` : `${days(m.days_per_move)} a move`;
    if (m.status === 'pending') note = this.incoming(m) ? `Challenge: ${what}` : `${m.invite_code ? 'Waiting for someone to join' : 'Waiting for them to accept'}${isLive(m) ? ' (live)' : ''}`;
    else if (m.status === 'finished') note = m.result === 'draw' ? 'Draw' : m.result === this.myColor(m) ? 'You won' : 'You lost';
    else if (isLive(m)) note = `Live game going on, ${this.isMyTurn(m) ? 'your turn' : 'their turn'}`;
    else if (this.late(m)) note = this.choosing(m) ? 'Their time ran out. Pause or end the game' : 'Your time ran out';
    else if (m.paused) note = `${this.isMyTurn(m) ? 'Your turn' : 'Their turn'}, clock paused`;
    else note = `${this.isMyTurn(m) ? 'Your turn' : 'Their turn'}, ${timeLeft(this.left(m))} left`;
    return `<button class="fr-row ${this.needsMe(m) ? 'mine' : ''}" data-game="${esc(m.id)}">
      <b>${esc(this.opponent(m))}</b><small>${note}</small></button>`;
  }

  homeHtml() {
    const { matches, friends, requests } = this.data;
    const pick = this.pick;
    const urgent = matches.filter((m) => this.needsMe(m)).sort((a, b) => isLive(b) - isLive(a) || new Date(a.deadline || 0) - new Date(b.deadline || 0));
    const live = this.data.live && pick.type === 'live';
    const waiting = matches.filter((m) => m.status !== 'finished' && !urgent.includes(m));
    const done = matches.filter((m) => m.status === 'finished');
    if (!friends.some((f) => f.id === pick.friend)) pick.friend = '';
    const seg = (key, options) => `<div class="segmented" data-seg="${key}">${options.map(([v, label]) => `<button data-v="${v}" class="${String(pick[key]) === String(v) ? 'active' : ''}">${label}</button>`).join('')}</div>`;
    return `
      ${urgent.length || waiting.length ? `<div class="card"><h3>Games</h3>${[...urgent, ...waiting].map((m) => this.gameRow(m)).join('')}</div>` : ''}
      <div class="card"><h3>Your ratings</h3>
        <div class="fr-ratings">${KINDS.map(([k, label]) => `<div><small>${label}</small><b>${this.rating(k) ?? '–'}</b></div>`).join('')}</div>
        ${this.unrated().length ? '<button class="btn wide" data-do="ratings">Add my other ratings</button>' : ''}
      </div>
      ${requests.length ? `<div class="card"><h3>Friend requests</h3>${requests.map((r) => `
        <div class="fr-req"><b>${esc(r.username)}</b>${r.incoming
          ? `<button class="btn primary" data-do="friend-yes" data-id="${esc(r.id)}">Accept</button><button class="btn" data-do="friend-no" data-id="${esc(r.id)}">Decline</button>`
          : `<span class="muted">asked</span><button class="btn" data-do="friend-no" data-id="${esc(r.id)}">Cancel</button>`}</div>`).join('')}</div>` : ''}
      <div class="card">
        <h3>New game</h3>
        <select class="field" id="fr-opponent" aria-label="Opponent">
          <option value="">Anyone with an invite link</option>
          ${friends.map((f) => `<option value="${esc(f.id)}" ${pick.friend === f.id ? 'selected' : ''}>${esc(f.username)}</option>`).join('')}
        </select>
        ${this.data.live ? `<h3>When</h3>${seg('type', [['live', 'Live, right now'], ['daily', 'Over days']])}` : ''}
        <h3>You play</h3>
        ${seg('color', [['w', 'White'], ['random', 'Random'], ['b', 'Black']])}
        ${live ? `<h3>Clock</h3>
        <select class="field" id="fr-tc" aria-label="Clock">${CLOCKS.map((t) => `<option value="${t.id}" ${t.id === pick.tc ? 'selected' : ''}>${t.name} ${t.id}</option>`).join('')}</select>
        <p class="note" id="fr-tc-note">${describeControl(timeControl(pick.tc))} You both need to be in the app. It counts toward your ${timeControl(pick.tc).name.toLowerCase()} rating.</p>`
    : `<h3>Time for each move</h3>
        ${seg('days', [[1, '1 day'], [3, '3 days'], [7, '7 days']])}`}
        <button class="btn primary wide" data-do="new-game">${pick.friend ? 'Send challenge' : 'Make invite link'}</button>
      </div>
      <form class="card" data-form="friend">
        <h3>Add a friend</h3>
        <div class="fr-inline"><input class="field" id="fr-friend" aria-label="Their username" placeholder="Their username" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16" required>
        <button class="btn primary">Add</button></div>
        <p class="note">Anyone who joins with your invite link becomes your friend too.</p>
      </form>
      <div class="card"><h3>Leaderboard</h3>
        <select class="field" id="fr-board" aria-label="Type of game">${KINDS.map(([k, label]) => `<option value="${k}" ${k === this.board ? 'selected' : ''}>${label} (${k === 'daily' ? 'against friends, over days' : 'live games and the coach'})</option>`).join('')}</select>
        <div id="fr-leaders">${this.leaderboardHtml()}</div>
        <p class="note">${friends.length ? '' : 'Add a friend and they’ll show up here. '}Everyone enters their own starting ratings.</p>
      </div>
      ${done.length ? `<div class="card"><h3>Finished games</h3>${done.map((m) => this.gameRow(m)).join('')}</div>` : ''}
      <div class="card">
        <h3>Your account</h3>
        <div id="fr-notify"></div>
        <form data-form="join" class="fr-inline"><input class="field" id="fr-join" aria-label="Invite code" placeholder="Have an invite code?" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="10" required><button class="btn">Join</button></form>
        ${friends.length ? `<details><summary>Remove a friend</summary>${friends.map((f) => `<div class="fr-req"><b>${esc(f.username)}</b><button class="btn" data-do="unfriend" data-id="${esc(f.id)}" data-arm="Tap again">Remove</button></div>`).join('')}</details>` : ''}
        ${this.connectHtml()}
        <div class="actions"><button class="btn" data-do="logout">Log out</button><button class="btn" data-do="delete" data-arm="Tap again to delete">Delete account</button></div>
      </div>`;
  }

  async renderNotify() {
    const el = $('fr-notify');
    if (!el) return;
    if (!online.canNotify) {
      el.innerHTML = '<p class="note">To get “your turn” notifications on an iPad or iPhone, add this app to your Home Screen and open it from there.</p>';
      return;
    }
    const on = await online.notifying();
    el.innerHTML = `<label class="row"><span>Tell me when it’s my turn</span><input type="checkbox" id="fr-notify-box" ${on ? 'checked' : ''}></label>`;
  }

  gameHtml() {
    const g = this.game;
    const mine = this.myColor(g);
    let actions = '';
    if (g.status === 'pending') {
      actions = this.incoming(g)
        ? '<div class="actions"><button class="btn primary" data-do="accept">Accept</button><button class="btn" data-do="decline">Decline</button></div>'
        : `${g.invite_code ? `<button class="btn primary wide" data-do="share">Share the invite link</button><p class="note">Or tell them the code: <b class="fr-code">${esc(g.invite_code)}</b></p>` : ''}
           <button class="btn wide" data-do="decline">Cancel this game</button>`;
    } else if (this.late(g)) {
      if (this.choosing(g)) {
        actions = `<button class="btn primary wide" data-do="pause">Pause the game</button>
          <button class="btn wide" data-do="end-time" data-arm="Tap again">${canWinOnTime(this.chess, mine) ? 'End it and take the win' : 'End it as a draw'}</button>
          ${canWinOnTime(this.chess, mine) ? '' : '<p class="note">You don’t have enough pieces to checkmate, so it can’t be a win.</p>'}`;
      }
    } else if (g.status === 'active') {
      const offered = g.draw_offer && g.draw_offer !== mine;
      actions = `${offered ? `<p class="fr-offer">${esc(this.opponent(g))} offered a draw.</p>
          <div class="actions"><button class="btn primary" data-do="draw">Accept draw</button><button class="btn" data-do="no-draw">Decline</button></div>` : ''}
        ${g.paused && !this.isMyTurn(g) ? `<button class="btn wide" data-do="resume">Start the clock again (${days(g.days_per_move)})</button>` : ''}
        <div class="actions">
          <button class="btn" data-do="draw" data-arm="Tap again" ${g.draw_offer ? 'disabled' : ''}>${g.draw_offer === mine ? 'Draw offered' : 'Offer draw'}</button>
          <button class="btn" data-do="resign" data-arm="Tap again">Resign</button>
        </div>`;
    } else if (this.data.friends.some((f) => f.id === (mine === 'w' ? g.black : g.white))) {
      actions = '<button class="btn primary wide" data-do="rematch">Rematch</button>';
    }
    const c = new Chess();
    const sans = g.moves.map((u) => applyUci(c, u)?.san || u);
    const plies = readOpening(g.moves);
    let list = '';
    for (let i = 0; i < sans.length; i += 2) {
      list += `<span class="num">${i / 2 + 1}.</span>`;
      for (const j of [i, i + 1]) {
        list += j < sans.length ? `<button class="mv ${j + 1 === this.shownPly() ? 'current' : ''}" data-ply="${j + 1}">${esc(sans[j])}${plies?.[j]?.book ? bookMark : ''}</button>` : '<span></span>';
      }
    }
    const lesson = g.status === 'finished' ? lessonHtml(this.ctx.lesson(g.id)) : '';
    return `${lesson ? `<div class="card lesson">${lesson}</div>` : ''}<div class="card">
      ${actions}
      ${this.viewPly === null ? '' : `<div class="viewbar"><button class="btn" data-do="prev" aria-label="Previous move">◀</button>
        <span>Move ${Math.ceil(this.viewPly / 2)} of ${Math.ceil(sans.length / 2)}</span>
        <button class="btn" data-do="next" aria-label="Next move">▶</button><button class="btn primary" data-do="now">Back to game</button></div>`}
      <div class="moves">${list}</div>
      ${g.status === 'finished' && g.moves.length ? '<button class="btn primary wide" data-do="review">Review game</button><button class="btn wide" data-do="analyze">🔭 Analyze</button>' : ''}
      <button class="btn wide" data-do="home">All games</button>
    </div>`;
  }

  // ----- Taps -----

  async act(action, args) {
    const done = await online.act(action, args);
    await this.refresh({ quiet: true });
    return done;
  }

  async share(code) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    if (navigator.share) {
      await navigator.share({ title: 'Chess', text: 'Play chess with me!', url }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(url).catch(() => { throw new Error(`Copy this link: ${url}`); });
      this.message = 'Link copied. Send it to your friend.';
    }
  }

  /** The things buttons do, by their data-do. */
  actions = {
    retry: () => { this.show('loading'); return this.refresh(); },
    'other-email': () => this.show('login'),
    'sign-in': async (provider) => {
      if (await online.signInWith(provider)) this.show('browser');
    },
    connect: async (provider) => {
      if (await online.signInWith(provider, { link: true })) this.message = 'Your browser opened so you can connect it. Come back here when you’re done.';
    },
    home: () => { this.openId = null; this.show('home'); return this.refresh({ quiet: true }); },
    'friend-yes': (id) => this.act('answer_friend', { request: id, accept: true }),
    'friend-no': (id) => this.act('answer_friend', { request: id, accept: false }),
    unfriend: async (id) => { await online.rpc('remove_friend', { friend: id }); await this.refresh({ quiet: true }); },
    'new-game': async () => {
      const { friend, color, days: d, tc } = this.pick;
      const live = this.data.live && this.pick.type === 'live';
      if (friend && live) {
        const { match } = await online.act('live_challenge', { friend, color, tc });
        this.rung.add(match);
        await this.refresh({ quiet: true });
        this.openGame(match);
      } else if (friend) {
        await this.act('challenge', { friend, color, days: d });
        this.message = 'Challenge sent.';
      } else {
        const { match } = live ? await online.rpc('live_invite', { color, tc }) : await online.rpc('create_invite', { color, days: d });
        this.rung.add(match);
        await this.refresh({ quiet: true });
        this.openGame(match);
      }
    },
    ratings: () => { this.show('ratings'); scrollTo({ top: 0 }); },
    'keep-ratings': () => this.show('home'),
    share: () => this.share(this.game.invite_code),
    accept: () => this.act('answer_challenge', { match: this.openId, accept: true }),
    decline: async () => {
      const id = this.openId;
      this.openId = null;
      this.view = 'home';
      await this.act('answer_challenge', { match: id, accept: false });
    },
    draw: () => this.act('offer_draw', { match: this.openId }),
    'no-draw': async () => { await online.rpc('decline_draw', { match: this.openId }); await this.refresh({ quiet: true }); },
    pause: () => this.act('answer_timeout', { match: this.openId, pause: true }),
    'end-time': () => this.act('answer_timeout', { match: this.openId, pause: false }),
    resume: () => this.act('resume_clock', { match: this.openId }),
    resign: () => this.act('resign', { match: this.openId }),
    rematch: async () => {
      const g = this.game;
      const mine = this.myColor(g);
      const other = { friend: mine === 'w' ? g.black : g.white, color: mine === 'w' ? 'b' : 'w' };
      const { match } = isLive(g) ? await online.act('live_challenge', { ...other, tc: g.tc }) : await online.act('challenge', { ...other, days: g.days_per_move });
      this.rung.add(match);
      await this.refresh({ quiet: true });
      this.openGame(match);
    },
    prev: () => this.showPly(this.shownPly() - 1),
    next: () => this.showPly(this.shownPly() + 1),
    now: () => this.showPly(Infinity),
    analyze: () => this.ctx.analyze({ ...this.forAnalysis(this.game), me: this.myColor(this.game), ply: this.shownPly() }),
    review: () => this.ctx.analyze({ ...this.forAnalysis(this.game), me: this.myColor(this.game), ply: 0, review: true }),
    logout: async () => { await online.logOut(); await this.loggedOut(); },
    delete: async () => { await online.rpc('delete_account'); this.ctx.accountDeleted(); await online.logOut(); await this.loggedOut(); },
  };

  async loggedOut() {
    this.stopWatching();
    this.data = null;
    this.openId = null;
    this.badge();
    this.show('login');
  }

  /** What each form does when it's sent, by its data-form. */
  forms = {
    email: async () => {
      this.email = $('fr-email').value.trim();
      await online.sendCode(this.email);
      this.show('code');
      $('fr-code')?.focus();
    },
    code: async () => {
      await online.checkCode(this.email, $('fr-code').value.replace(/\D/g, ''));
      this.show('loading');
      await this.refresh();
      online.keepNotifications().catch((err) => console.warn(err));
    },
    username: async () => {
      await online.rpc('set_username', { name: $('fr-name').value.trim() });
      await this.refresh();
      online.keepNotifications().catch((err) => console.warn(err));
    },
    ratings: async () => {
      const inputs = [...$('fr-body').querySelectorAll('.fr-rate input')];
      await online.rpc('set_ratings', { ratings: Object.fromEntries(inputs.map((i) => [i.name, Number(i.value)])) });
      this.view = 'loading';
      await this.refresh();
    },
    friend: async () => {
      const name = $('fr-friend').value.trim();
      await online.act('add_friend', { name });
      $('fr-friend').value = '';
      $('fr-friend').blur();
      await this.refresh({ quiet: true });
      this.message = this.data.friends.some((f) => f.username.toLowerCase() === name.toLowerCase()) ? 'You are now friends.' : 'Friend request sent.';
    },
    join: async () => {
      const { match } = await online.act('join_invite', { code: $('fr-join').value });
      $('fr-join').blur();
      await this.refresh({ quiet: true });
      this.openGame(match);
    },
  };

  bind() {
    const body = $('fr-body');
    body.addEventListener('submit', (e) => {
      e.preventDefault();
      this.run(this.forms[e.target.dataset.form]);
    });
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.lesson) return this.ctx.tryAgain(btn.dataset.lesson, 'friends');
      if (btn.dataset.game) return this.openGame(btn.dataset.game);
      if (btn.dataset.ply) return this.showPly(Number(btn.dataset.ply));
      if (btn.dataset.start) {
        for (const i of body.querySelectorAll('.fr-rate input')) i.value = btn.dataset.start;
        return;
      }
      const seg = btn.closest('[data-seg]');
      if (seg) {
        const key = seg.dataset.seg;
        this.pick[key] = key === 'days' ? Number(btn.dataset.v) : btn.dataset.v;
        for (const b of seg.children) b.classList.toggle('active', b === btn);
        if (key === 'type') this.update();
        return;
      }
      if (!btn.dataset.do) return;
      // Two taps for things that can't be undone.
      if (btn.dataset.arm && !btn.classList.contains('armed')) {
        const label = btn.textContent;
        btn.classList.add('armed');
        btn.textContent = btn.dataset.arm;
        setTimeout(() => { btn.classList.remove('armed'); btn.textContent = label; }, 3000);
        return;
      }
      this.run(() => this.actions[btn.dataset.do](btn.dataset.id));
    });
    body.addEventListener('change', (e) => {
      if (e.target.id === 'fr-opponent') {
        this.pick.friend = e.target.value;
        body.querySelector('[data-do="new-game"]').textContent = this.pick.friend ? 'Send challenge' : 'Make invite link';
      }
      if (e.target.id === 'fr-tc') {
        this.pick.tc = e.target.value;
        this.update();
      }
      if (e.target.id === 'fr-board') {
        this.board = e.target.value;
        $('fr-leaders').innerHTML = this.leaderboardHtml();
      }
      if (e.target.id === 'fr-notify-box') {
        const on = e.target.checked;
        this.run(async () => {
          try {
            await (on ? online.startNotifications() : online.stopNotifications());
          } finally {
            this.renderNotify();
          }
        });
      }
    });
    // Catch up as soon as the app is opened again.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.data && !this.sending) this.refresh({ quiet: true });
    });
  }
}
