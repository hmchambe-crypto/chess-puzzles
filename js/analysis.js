// The analysis board: go through a game or any position, try moves for both
// sides, see the engine's best moves, and have the coach explain what's going on
// by moving the pieces (js/explain.js decides what it says).

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { QUESTIONS, Talk, aboutPiece, moveWords, whoIsWinning } from './explain.js';
import { FAMOUS } from './famous.js';
import { lessonHtml } from './pages.js';
import * as insight from './insight.js';
import * as speech from './speech.js';
import * as coachAI from './coach-ai.js';
import { loadOpenings, bookMark, openingHtml, readOpening } from './openings.js';
import { loadMasters, mastersHtml, mastersLoaded } from './masters.js';
import { applyUci, drawGame, pieceName, showBoard, tryMove, uci, wait } from './chess-util.js';
import { rate, ratingIcon, ratingMark, tacticShort, tacticWords, tactics, tally } from './review.js';
import { skill } from './skills.js';

const START = new Chess().fen();
const COLORS = { w: '#4fa8ff', b: '#ff9a2e' };   // like the glow of each side's moves
const LOOK = { lines: 3, ms: 1500, depth: 18 };
const QUICK = { lines: 2, ms: 350, depth: 13, group: 'game' };  // two moves, to tell when only one was any good
const SURE = { lines: 3, ms: 800, depth: 18, group: 'game' };
const DOUBTS = 16;  // moves of a game that get the closer look
/** The order ratings are listed in, best first. */
const RATING_ORDER = ['brilliant', 'great', 'best', 'good', 'book', 'inaccuracy', 'miss', 'mistake', 'blunder'];
const PACE = { slow: 1.5, normal: 1, fast: 0.6 };
const RESULTS = { win: 'You won', loss: 'You lost', draw: 'Draw' };
const ASK = [['best', 'Best move'], ['why', 'Why this move?'], ['threat', 'The threat'], ['danger', 'In danger'], ['winning', 'Who’s winning'], ['next', 'What’s next']];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const cap = (s) => s && s[0].toUpperCase() + s.slice(1);
/** A short name for a text, the same every time. */
const hash = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0; return h.toString(36); };
const MIN_PLIES = 8;  // shorter games have nothing to learn from (see js/games.js)

/** One position in the tree of moves. kids[0] carries on the line; the others are tries. */
const makeNode = (parent, m, fen, game) => ({ parent, m, uci: m && uci(m), fen, game, kids: [], ply: parent ? parent.ply + 1 : 0 });

export class AnalysisMode {
  /** ctx also has: finishedGames() lists games to look at: [{ id, title, note, startFen, moves, color, at }] */
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = null;
    this.root = this.node = makeNode(null, null, START, true);
    this.info = { title: 'New board', me: null };
    this.picker = false;
    this.talk = null;      // the explanation on show: { title, steps, i, playing, base }
    this.asking = 0;       // goes up with every question, so a late answer knows it's not wanted
    this.mic = null;       // the open mic, while it is on (desktop app only)
    this.aiBusy = false;   // a question is with the AI, or a clip is being turned into text
    this.chat = [];        // the last typed questions and their answers, for follow-up questions (js/coach-ai.js)
    this.picking = false;  // waiting for a tap on the piece to ask about
    this.checking = null;  // how far the review of the whole game is, 0 to 1
    this.rev = null;       // the finished review of the game on the board: { tactics: [{ ply, color, skill }], earned: [skill ids] }
    this.active = false;
    this.bind();
  }

  get s() {
    const s = (this.ctx.state.analysis ||= {});
    s.lines ??= true;
    s.masters ??= true;
    s.voice ??= true;
    s.pace ??= 'normal';
    return s;
  }

  // ----- Mode hooks -----

  enter() {
    this.active = true;
    this.engine ||= this.ctx.analyst;
    $('analysis-panel').hidden = false;
    document.body.classList.add('coach-board');
    if (!this.loaded) {
      this.loaded = true;
      const saved = this.s.open;
      if (saved) this.restore(saved);
      else this.picker = true;
    }
    this.showPicker(this.picker);
    this.startWanted();
  }

  leave() {
    this.active = false;
    this.stopTalk({ redraw: false });
    this.stopMic();
    this.checking = null;
    this.engine.drop('live');
    this.engine.drop('coach');
    this.engine.drop('game');
    $('analysis-panel').hidden = true;
    $('evalbar').hidden = true;
    this.ctx.board.setBadge(null);
    document.body.classList.remove('coach-board');
  }

  openingsLoaded() { if (!this.picker) this.renderAll(); }

  get chess() { return new Chess((this.talk?.shown || this.node).fen); }

  canMove() { return this.active && !this.picker && !this.talk && !this.picking; }

  destsFor(sq) { return this.canMove() ? this.chess.moves({ square: sq, verbose: true }).map((m) => m.to) : []; }

  legalMoves() { return this.canMove() ? this.chess.moves({ verbose: true }) : []; }

  // ----- Opening something -----

  /**
   * game: { title, startFen, moves (UCI), me: 'w' | 'b' | null, ply }
   * id is set for the player's own games, with color (the side they played) and result once it's over.
   * pasted: { white, black, result } for one that was pasted in. review: go through the whole game straight away.
   */
  open({ title, startFen = START, moves = [], me = null, ply = 0, id = null, pasted = null, color = null, result = null, review = false }) {
    this.stopTalk({ redraw: false });
    this.checking = null;
    this.engine?.drop('game');
    const chess = new Chess(startFen);
    this.root = makeNode(null, null, chess.fen(), true);
    let n = this.root;
    this.node = this.root;
    for (const u of moves) {
      const m = applyUci(chess, u);
      if (!m) break;
      const next = makeNode(n, m, chess.fen(), true);
      n.kids.push(next);
      n = next;
      if (n.ply === ply) this.node = n;
    }
    this.info = { title, me, id, pasted, mine: id && !pasted ? color : null, over: Boolean(result) };
    this.rev = null;
    this.wantReview = review && n.ply > 0;
    this.chat = [];
    this.flipped = me === 'b' || (!me && !moves.length && this.root.fen.split(' ')[1] === 'b');
    this.loaded = true;
    if (this.active) this.showPicker(false);
    else this.picker = false;
    this.save();
    this.startWanted();
  }

  /** Starts the review a game was opened for, once the board is showing. */
  startWanted() {
    if (!this.wantReview || !this.active || this.picker) return;
    this.wantReview = false;
    this.checkGame();
  }

  save() {
    const strip = (n) => [n.uci, n.game ? 1 : 0, ...n.kids.map(strip)];
    const line = this.mainLine();
    // A finished review is kept with the game: each move's rating, and who was winning after it.
    const rev = this.rev && { ...this.rev, r: line.slice(1).map((n) => n.rating), w: line.map((n) => n.white ?? null) };
    this.s.open = { ...this.info, rev, flipped: this.flipped, startFen: this.root.fen, tree: this.root.kids.map(strip), at: this.path().map((n) => n.uci) };
    this.ctx.save();
  }

  restore({ title, me, id = null, pasted = null, mine = null, over = false, rev = null, flipped, startFen, tree, at }) {
    try {
      this.root = makeNode(null, null, startFen, true);
      const grow = (parent, [u, game, ...kids]) => {
        const chess = new Chess(parent.fen);
        const m = applyUci(chess, u);
        if (!m) return;
        const n = makeNode(parent, m, chess.fen(), Boolean(game));
        parent.kids.push(n);
        for (const k of kids) grow(n, k);
      };
      for (const k of tree) grow(this.root, k);
      this.node = this.root;
      for (const u of at) this.node = this.node.kids.find((k) => k.uci === u) || this.node;
      Object.assign(this, { info: { title, me, id, pasted, mine, over }, flipped });
      const line = this.mainLine();
      if (rev?.r?.length === line.length - 1 && rev.w?.every((w) => w !== null)) {
        line.forEach((n, i) => { n.white = rev.w[i]; if (i) n.rating = rev.r[i - 1]; });
        this.rev = { tactics: rev.tactics || [], earned: rev.earned || [] };
      }
    } catch (err) {
      console.warn(err);
      this.root = this.node = makeNode(null, null, START, true);
      this.picker = true;
    }
  }

  /** Reads pasted text: a position (FEN) or a game (PGN, or just its moves). Throws if it's neither. */
  openText(text) {
    text = text.trim();
    if (/^([pnbrqk1-8]+\/){7}[pnbrqk1-8]+(\s|$)/i.test(text)) {
      const f = text.split(/\s+/);
      const fen = [f[0], f[1] || 'w', f[2] || '-', f[3] || '-', f[4] || '0', f[5] || '1'].join(' ');
      const chess = new Chess(fen);
      const waiting = new Chess(fen.replace(/ [wb] /, chess.turn() === 'w' ? ' b ' : ' w ').replace(/^(\S+ \S+ \S+) \S+/, '$1 -'));
      if (waiting.inCheck()) throw new Error('In that position the side that just moved is in check, so it can’t be real.');
      return this.open({ title: 'Your position', startFen: fen });
    }
    const chess = new Chess();
    chess.loadPgn(text);
    const h = chess.getHeaders();
    const moves = chess.history({ verbose: true });
    if (!moves.length) throw new Error('There are no moves in that.');
    const named = (n) => n && n !== '?';
    const ucis = moves.map(uci);
    this.open({
      title: named(h.White) && named(h.Black) ? `${h.White} against ${h.Black}` : 'Your game', startFen: h.FEN || START, moves: ucis,
      // The same game pasted again is the same game.
      id: `pasted-${hash(`${h.FEN || ''} ${ucis.join(' ')}`)}`,
      pasted: { white: named(h.White) ? h.White : '', black: named(h.Black) ? h.Black : '', result: h.Result || '' },
    });
  }

  showPicker(on) {
    this.stopTalk({ redraw: false });
    this.picker = on;
    // Upright, the list takes the place of the board.
    document.body.classList.toggle('no-game', on);
    $('an-picker').hidden = !on;
    $('an-main').hidden = on;
    if (!on) return this.renderAll();
    this.engine.drop('live');
    this.ctx.setStatus('Analysis board', 'Pick a game, or start with a new board.', '');
    this.ctx.setOpening('');
    this.ctx.board.setInteractive(false);
    this.ctx.board.setBadge(null);
    $('evalbar').hidden = true;
    $('mat-me').innerHTML = $('mat-coach').innerHTML = '';
    const games = (this.games = this.ctx.finishedGames());
    const row = (g, kind, i) => `<button class="fr-row" data-open="${kind}" data-i="${i}"><b>${esc(g.title)}</b><small>${esc(g.note)}</small></button>`;
    $('an-games').innerHTML = games.length ? games.map((g, i) => row(g, 'mine', i)).join('') : '<p class="note">Finish a game with the coach or a friend and it shows up here.</p>';
    $('an-famous').innerHTML = FAMOUS.map((g, i) => row({ title: g.name, note: `${g.white} against ${g.black}, ${g.year}. ${g.note}` }, 'famous', i)).join('');
    $('an-close').hidden = !this.s.open;
    $('an-error').textContent = '';
    scrollTo(0, 0);
    document.querySelector('.panel').scrollTop = 0;
  }

  // ----- Moving about -----

  /** Moves from the start to a node. */
  path(node = this.node) {
    const out = [];
    for (let n = node; n.parent; n = n.parent) out.unshift(n);
    return out;
  }

  go(node, { sound = false } = {}) {
    if (!node) return;
    this.stopTalk({ redraw: false });
    const forward = node.parent === this.node;
    this.node = node;
    if (sound && forward) this.ctx.playSound(node.m);
    this.renderAll();
    this.save();
    showBoard();
  }

  forward() { this.go(this.node.kids[0], { sound: true }); }
  back() { this.go(this.node.parent); }
  toStart() { this.go(this.root); }
  toEnd() { let n = this.node; while (n.kids[0]) n = n.kids[0]; this.go(n); }

  /** Adds a move after `node`, or finds it if it's there already. */
  add(node, u) {
    const known = node.kids.find((k) => k.uci === u);
    if (known) return known;
    const chess = new Chess(node.fen);
    const m = applyUci(chess, u);
    if (!m) return null;
    const n = makeNode(node, m, chess.fen(), false);
    node.kids.push(n);
    return n;
  }

  async onMove(from, to) {
    if (!this.canMove()) return;
    const node = this.node;
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.ctx.board.askPromotion(piece.color);
      if (this.node !== node || !this.canMove()) return;
    }
    const m = (piece?.type !== 'p' || !'18'.includes(to[1]) || promotion) && tryMove(new Chess(node.fen), { from, to, promotion });
    if (m) this.go(this.add(node, uci(m)), { sound: true });
    else this.draw();
  }

  clearTries() {
    const prune = (n) => { n.kids = n.kids.filter((k) => k.game); n.kids.forEach(prune); };
    let n = this.node;
    while (!n.game) n = n.parent;
    prune(this.root);
    this.go(n);
  }

  // ----- The engine -----

  /** Thinks about the position on the board, showing what it finds as it goes. */
  async think() {
    const node = this.node;
    this.engine.drop('live');
    const took = (r) => {
      if (!r) return;
      this.setSeen(node, r);
      if (this.active && !this.picker && this.node === node) this.renderSeen();
    };
    const opts = { ...LOOK, group: 'live' };
    took(await this.engine.look(node.fen, { ...opts, onUpdate: took }));
    // The move before is needed to say how good this one was.
    if (this.node === node && node.parent && !node.parent.seen) {
      const r = await this.engine.look(node.parent.fen, opts);
      if (r) this.setSeen(node.parent, r);
      if (this.active && !this.picker && this.node === node) this.renderSeen();
    }
  }

  setSeen(node, r) {
    node.seen = r;
    const turn = node.fen.split(' ')[1];
    if (r.lines.length) node.white = insight.whiteScore(r.lines[0].score, turn);
    else node.white = new Chess(node.fen).isCheckmate() ? (turn === 'w' ? -MATE : MATE) : 0;
  }

  /** How good the move leading to a node was: what the review settled on, or else what the engine says so far. */
  verdict(node) {
    return node.rating ? insight.rating(node.rating) : this.liveVerdict(node);
  }

  /** The same from what the engine has found, once both positions have been looked at. */
  liveVerdict(node) {
    const before = node.parent?.seen?.lines;
    if (!before?.[0] || node.white === undefined) return null;
    return rate({ fen: node.parent.fen, move: node.uci, top: before[0], second: before[1], after: insight.whiteScore(node.white, node.m.color),
      book: this.bookOf(node), prev: node.parent.m });
  }

  /** { name } if the move leading to a node is a known opening move. */
  bookOf(node) {
    if (!node.parent) return null;
    const p = readOpening(this.path(node).map((n) => n.uci), this.root.fen)?.[node.ply - 1];
    return p?.book ? { name: p.name } : null;
  }

  mainLine() {
    const out = [this.root];
    for (let n = this.root; n.kids[0]?.game; n = n.kids[0]) out.push(n.kids[0]);
    return out;
  }

  /** The review: goes through every move of the game, rates it, and finds the tactics that were landed. */
  async checkGame() {
    if (this.checking !== null) return;
    const root = this.root;
    const line = this.mainLine();
    if (line.length < 2) return;
    const token = (this.checkToken = {});
    this.checking = 0;
    this.renderCheck();
    const look = async (n, opts) => {
      const r = await this.engine.look(n.fen, opts);
      if (token !== this.checkToken || this.checking === null || this.root !== root) return false;
      if (r) this.setSeen(n, r);
      return true;
    };
    for (const [i, n] of line.entries()) {
      if (!n.seen && !await look(n, QUICK)) return;
      this.checking = ((i + 1) / line.length) * 0.75;
      if (i % 4 === 0) this.renderCheck();
    }
    // A closer look before calling anything a big moment: the biggest swings first.
    const swing = (n) => Math.abs(insight.whiteShare(n.white) - insight.whiteShare(n.parent.white));
    const doubts = line.slice(1).filter((n) => this.liveVerdict(n)?.big).sort((a, b) => swing(b) - swing(a)).slice(0, DOUBTS);
    for (const [i, n] of doubts.entries()) {
      if (!await look(n.parent, SURE) || !await look(n, SURE)) return;
      this.checking = 0.75 + ((i + 1) / doubts.length) * 0.25;
      this.renderCheck();
    }
    this.checking = null;
    this.finishReview(line);
  }

  /** Settles each move's rating, finds the tactics, and counts the player's own toward their skills. */
  finishReview(line) {
    for (const n of line.slice(1)) n.rating = this.liveVerdict(n)?.id || null;
    const plies = line.slice(1).map((n) => ({
      fen: n.parent.fen, m: n.m, uci: n.uci, rating: n.rating, after: insight.whiteScore(n.white, n.m.color),
      top: n.parent.seen?.lines[0], line: n.seen?.lines[0]?.line || [],
    }));
    this.rev = { tactics: tactics(plies), earned: [] };
    this.countTactics();
    this.save();
    if (this.active && !this.picker) this.renderAll();
  }

  /** The side whose tactics count toward skills: the player's own, in a game that's over. null if none do. */
  countedSide() {
    const { id, me, mine, pasted, over } = this.info;
    if (!id || !me) return null;
    if (pasted) return me;
    return over && me === mine ? me : null;
  }

  countTactics() {
    const side = this.countedSide();
    if (!this.rev || !side) return;
    const counts = {};
    for (const t of this.rev.tactics) if (t.color === side) counts[t.skill] = (counts[t.skill] || 0) + 1;
    const won = this.ctx.learn.landedIn(this.info.id, counts);
    this.rev.earned = [...new Set([...this.rev.earned, ...won.map((w) => w.id)])];
    if (won.length) this.ctx.playEvent('win', 300);
  }

  /** The tactic landed with the move leading to a node, if the review found one. */
  tacticAt(node) {
    return (node.game && this.rev?.tactics.find((t) => t.ply === node.ply)) || null;
  }

  /** How far a landed tactic brought its skill, counted as of that move: { n, goal, earned }, or null if it doesn't count. */
  landCount(t) {
    const side = this.countedSide();
    const row = t.color === side && this.ctx.learn.landed().find((r) => r.id === t.skill);
    if (!row) return null;
    const mine = this.rev.tactics.filter((x) => x.color === side && x.skill === t.skill);
    const n = row.n - mine.length + mine.indexOf(t) + 1;
    return { n, goal: row.goal, earned: n >= row.goal };
  }

  /** The moves of the game worth stopping at: the great, the costly, and the tactics. */
  bigs() {
    if (!this.rev) return [];
    return this.mainLine().slice(1).filter((n) => insight.RATINGS[n.rating]?.big || this.tacticAt(n));
  }

  /** Jumps to the next big moment (d = 1) or the one before (d = -1). */
  goBig(d) {
    const bigs = this.bigs();
    let at = this.node;
    while (!at.game) at = at.parent;  // from a try, count from where it left the game
    const next = d > 0 ? bigs.find((n) => n.ply > at.ply) : bigs.findLast((n) => n.ply < at.ply || (n === at && this.node !== at));
    if (next) this.go(next, { sound: next.parent === this.node });
  }

  // ----- The coach -----

  words() { return new Talk(this.info.me); }

  /** What a question about a node is given to work with (see QUESTIONS in js/explain.js). */
  asked(node) {
    return {
      fen: node.fen,
      last: node.parent && { fen: node.parent.fen, move: node.uci },
      trail: this.path(node).map((n) => n.m),
      book: this.bookOf(node),
      look: (fen) => this.engine.look(fen, LOOK),
      talk: this.words(),
      me: this.info.me,
    };
  }

  /** Shows or hides the box for typed questions: only the desktop app with an AI connected has it. */
  setAI(on) {
    $('an-ai').hidden = !on;
    $('an-mic').hidden = !on;
    $('an-ai-note').hidden = true;
    if (!on) this.stopMic();
  }

  aiNote(text) {
    $('an-ai-note').textContent = text;
    $('an-ai-note').hidden = !text;
  }

  // ----- The open mic (desktop app only) -----

  async toggleMic() {
    if (this.mic) return this.stopMic();
    this.primeVoice();
    const { OpenMic } = await import('./mic.js');
    const mic = new OpenMic({
      onSpeech: (clip) => this.heard(clip),
      onTalking: (on) => $('an-mic').classList.toggle('talking', on),
      // Not while the coach is talking (it would hear itself) or an answer is on its way.
      blocked: () => !this.active || this.picker || this.aiBusy || this.talk?.playing || speech.speaking(),
    });
    try {
      await mic.start();
    } catch (err) {
      this.aiNote(err.message);
      return;
    }
    this.mic = mic;
    this.aiNote('Listening. Ask a question, or say a move like “knight f3”.');
    this.renderMic();
  }

  stopMic() {
    if (!this.mic) return;
    this.mic.stop();
    this.mic = null;
    this.renderMic();
  }

  renderMic() {
    const on = Boolean(this.mic);
    $('an-mic').setAttribute('aria-pressed', String(on));
    $('an-mic').textContent = on ? '🎙 Mic on' : '🎙 Mic off';
    if (!on) $('an-mic').classList.remove('talking');
  }

  /** Something was said: a move is played, anything else is a question for the coach. */
  async heard(clip) {
    const node = this.node;
    let text = '';
    this.aiBusy = true;
    try {
      text = await coachAI.transcribe(clip);
    } catch (err) {
      this.aiNote(err instanceof coachAI.CoachAIError ? err.message : 'Couldn’t work out what was said.');
      if (!(err instanceof coachAI.CoachAIError)) console.error(err);
    } finally {
      this.aiBusy = false;
    }
    // A cough or a word in passing: not worth an answer.
    if (!this.mic || !this.active || this.picker || this.node !== node || text.replace(/[^a-z0-9]/gi, '').length < 2) return;
    const { spokenMove } = await import('./voice-moves.js');
    const move = spokenMove(new Chess(node.fen).moves({ verbose: true }), text);
    if (move) {
      this.stopTalk();
      this.aiNote(`Heard: ${text}`);
      this.onMove(move.from, move.to);
    } else {
      $('an-ai-q').value = text;
      this.askAI(text);
    }
  }

  /** A typed question, answered by the player's own AI from the engine's facts. */
  async askAI(question) {
    this.primeVoice();
    const node = this.node;
    this.stopTalk({ redraw: false });
    this.draw();
    const token = ++this.asking;
    const send = $('an-ai-send'), note = $('an-ai-note');
    send.disabled = true;
    send.classList.add('busy');
    note.hidden = true;
    this.aiBusy = true;
    let answer = null, problem = '';
    try {
      answer = await coachAI.answer(question, this.asked(node), this.chat);
    } catch (err) {
      problem = err instanceof coachAI.CoachAIError ? err.message : 'Something went wrong. Try again in a moment.';
      if (!(err instanceof coachAI.CoachAIError)) console.error(err);
    }
    send.disabled = false;
    send.classList.remove('busy');
    this.aiBusy = false;
    if (token !== this.asking || this.node !== node || !this.active || this.picker) return;
    if (!answer) {
      note.textContent = problem;
      note.hidden = false;
      return;
    }
    this.chat = [...this.chat, { question, answer: answer.steps.map((s) => s.text).join(' ') }].slice(-3);
    $('an-ai-q').value = '';
    this.startTalk(answer);
  }

  async ask(kind) {
    this.primeVoice();
    const node = this.node;
    this.stopTalk({ redraw: false });
    this.draw();
    const token = ++this.asking;
    this.setAskBusy(kind);
    let answer = null;
    try {
      answer = await QUESTIONS[kind](this.asked(node));
    } catch (err) {
      console.error(err);
    }
    if (token !== this.asking || this.node !== node || !this.active || this.picker) return;
    this.setAskBusy(null);
    this.startTalk(answer || { title: 'I couldn’t work that out', steps: [{ text: 'Try again in a moment.', arrows: [], rings: [] }] });
  }

  setAskBusy(kind) {
    for (const b of $('an-ask').children) {
      b.classList.toggle('busy', b.dataset.ask === kind);
      b.setAttribute('aria-busy', String(b.dataset.ask === kind));
    }
  }

  /** Waits for a tap on the piece to talk about. */
  pickPiece(on = true) {
    this.stopTalk();
    this.picking = on;
    this.ctx.board.setTapMode(on);
    if (!on) this.ctx.board.setInteractive(this.canMove());
    this.renderStatus();
    this.renderAsk();
    if (on) showBoard();
  }

  onTap(sq) {
    if (!this.picking) return;
    const answer = aboutPiece(this.node.fen, sq, this.words());
    if (!answer) return;  // an empty square: keep waiting
    this.primeVoice();
    this.pickPiece(false);
    this.startTalk(answer);
  }

  primeVoice() { if (this.s.voice) speech.prime(); }

  /** Works out what the board looks like at each step, then plays them. */
  startTalk({ title, steps }) {
    let at = this.node;
    let from = this.node;       // the tree position the moves on show follow from
    let moves = [];
    const boards = steps.map((s) => {
      if (s.back) {
        at = from = s.back === 'before' ? this.node.parent : this.node;
        moves = [];
      }
      if (s.pass) {
        // The other side moves twice, which can't be kept as a try.
        const f = at.fen.split(' ');
        f[1] = f[1] === 'w' ? 'b' : 'w';
        f[3] = '-';
        at = { ...at, fen: f.join(' ') };
        from = null;
      }
      if (s.move) {
        const chess = new Chess(at.fen);
        const m = applyUci(chess, s.move);
        if (m) {
          at = { fen: chess.fen(), m };
          moves = [...moves, s.move];
        }
      }
      return { fen: at.fen, m: at.m, from, moves };
    });
    this.talk = { title, steps, boards, i: -1, playing: true, shown: null };
    this.engine.drop('live');
    this.ctx.board.setInteractive(false);
    this.ctx.board.clearUserShapes();
    $('an-talk').hidden = false;
    $('an-ask-card').hidden = true;
    $('an-nav').hidden = true;
    $('an-rev').hidden = true;
    $('status').hidden = true;
    this.renderTalk();
    showBoard();
    this.playTalk();
  }

  async playTalk() {
    const talk = this.talk;
    const run = (talk.run = {});
    talk.playing = true;
    const current = () => this.talk === talk && talk.run === run && talk.playing;
    while (current() && talk.i < talk.steps.length - 1) {
      this.showStep(talk.i + 1);
      const { text } = talk.steps[talk.i];
      const pace = PACE[this.s.pace];
      const reading = (900 + text.split(' ').length * 300) * pace + this.ctx.board.showLeft();
      await Promise.all([wait(reading), this.s.voice ? speech.say(text, { rate: { slow: 0.8, normal: 0.95, fast: 1.15 }[this.s.pace] }).then(() => wait(350 * pace)) : null]);
    }
    if (current()) {
      talk.playing = false;
      this.renderTalk();
    }
  }

  showStep(i) {
    const { talk } = this;
    const before = talk.shown;
    const step = talk.steps[i];
    talk.shown = talk.boards[i];
    const played = Boolean(step.move) && i === talk.i + 1;
    talk.i = i;
    if (played) this.ctx.playSound(talk.shown.m);
    if (!before || before.fen !== talk.shown.fen) this.drawBoard(talk.shown.fen, talk.shown.m);
    // Arrows wait for the piece to land.
    const after = played ? 450 + this.ctx.board.showLeft() : 0;
    this.ctx.board.setAutoShapes([
      ...step.rings.map((r) => ({ from: r.square, to: r.square, color: COLORS[r.by], star: true, after })),
      ...step.arrows.map((a, n) => ({ from: a.from, to: a.to, color: a.kind === 'guard' ? '#c9d8f5' : COLORS[a.by], star: true, dashed: a.kind === 'guard', after: after + n * 350 })),
    ]);
    this.renderTalk();
  }

  /** The person stepped: carry on by hand. */
  stepTalk(d) {
    const { talk } = this;
    if (!talk) return;
    speech.stop();
    talk.run = null;
    talk.playing = false;
    const i = Math.max(0, Math.min(talk.steps.length - 1, talk.i + d));
    if (i !== talk.i) this.showStep(i);
    else this.renderTalk();
  }

  toggleTalk() {
    const { talk } = this;
    if (!talk) return;
    if (talk.playing) return this.stepTalk(0);
    this.primeVoice();
    if (talk.i >= talk.steps.length - 1) talk.i = -1;  // again from the start
    this.playTalk();
  }

  stopTalk({ redraw = true } = {}) {
    speech.stop();
    this.asking++;
    this.setAskBusy(null);
    if (this.picking) { this.picking = false; this.ctx.board.setTapMode(false); }
    if (!this.talk) return;
    this.talk = null;
    $('an-talk').hidden = true;
    $('an-ask-card').hidden = false;
    $('an-nav').hidden = false;
    $('an-rev').hidden = false;
    $('status').hidden = false;
    this.ctx.board.setAutoShapes([]);
    if (redraw) this.renderAll();
  }

  /** Goes on from the position the coach is showing, keeping its moves as a try. */
  exploreFromTalk() {
    const { from, moves } = this.talk.boards[this.talk.i];
    let n = from;
    for (const u of moves) n = this.add(n, u) || n;
    this.go(n);
  }

  // ----- Drawing -----

  renderAll() {
    this.draw();
    this.renderAsk();
    this.renderMoves();
    this.renderCheck();
    this.renderMove();
    this.renderSeen();
    this.renderMasters();
    const { me } = this.info;
    $('an-title').textContent = this.info.title;
    for (const b of $('an-side').children) b.classList.toggle('active', b.dataset.v === (me || ''));
    $('an-lines-on').checked = this.s.lines;
    $('an-voice').setAttribute('aria-pressed', String(this.s.voice));
    $('an-voice').hidden = !speech.supported;
    $('an-voice').textContent = this.s.voice ? '🔊 Voice on' : '🔇 Voice off';
    for (const b of $('an-pace').children) b.classList.toggle('active', b.dataset.v === this.s.pace);
    $('an-start').disabled = $('an-prev').disabled = !this.node.parent;
    $('an-next').disabled = $('an-end').disabled = !this.node.kids.length;
    this.ctx.board.setInteractive(this.canMove());
    if (!this.node.seen || this.node.seen.lines.length < Math.min(3, this.chess.moves().length)) this.think();
    else if (this.node.parent && !this.node.parent.seen) this.think();
    else this.engine.drop('live');
  }

  draw() {
    this.drawBoard(this.node.fen, this.node.m);
    this.drawBest();
    this.drawBadge();
  }

  /** The bubble by the piece that just moved, when its move was more than ordinary. */
  drawBadge() {
    const n = this.node;
    const v = n.m && !this.talk ? this.verdict(n) : null;
    const t = this.tacticAt(n);
    if (!v || (!t && ['good', 'book'].includes(v.id))) return this.ctx.board.setBadge(null);
    const count = t && this.landCount(t);
    this.ctx.board.setBadge({
      sq: n.m.to, cls: `tone-${v.tone} ${v.id}`,
      html: `${ratingIcon(v.id, 18)}<span><b>${v.label}</b>${t ? `<small>${tacticShort(t.skill)}${count ? ` ${count.n}/${count.goal}` : ''}</small>` : ''}</span>`,
    });
  }

  drawBoard(fen, m) {
    const { board, iconUrl } = this.ctx;
    board.setBadge(null);
    const chess = new Chess(fen);
    const near = this.flipped ? 'b' : 'w';
    board.setOrientation(near);
    drawGame(board, chess, m, { wrong: [], right: [] });
    const { me } = this.info;
    const name = (c) => (!me ? (c === 'w' ? 'White' : 'Black') : c === me ? 'You' : 'Them');
    $('mat-me').innerHTML = insight.materialHtml(chess, near, name(near), iconUrl);
    $('mat-coach').innerHTML = insight.materialHtml(chess, near === 'w' ? 'b' : 'w', name(near === 'w' ? 'b' : 'w'), iconUrl);
  }

  /** The engine's favorite move as an arrow. */
  drawBest() {
    if (this.talk) return;
    const best = this.s.lines && this.node.seen?.lines[0]?.move;
    const key = best && this.node.fen + best;
    if (key && key === this.bestShown && this.ctx.board.autoShapes.length) return;
    this.bestShown = key;
    this.ctx.board.setAutoShapes(best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), color: COLORS[this.node.fen.split(' ')[1]], star: true }] : []);
  }

  /** Everything that depends on what the engine has found so far. */
  renderSeen() {
    const { node } = this;
    if (!this.talk) this.drawBest();
    const bar = $('evalbar');
    bar.hidden = false;
    bar.classList.toggle('flipped', Boolean(this.flipped));
    bar.classList.toggle('pending', node.white === undefined);
    if (node.white !== undefined) {
      const over = node.seen?.over && !insight.isMate(node.white);
      bar.style.setProperty('--share', `${insight.whiteShare(node.white)}%`);
      $('eval-label').textContent = over ? '½' : insight.evalText(node.white);
      $('eval-label').className = node.white >= 0 ? 'top-white' : 'top-black';
      bar.title = `Evaluation ${insight.evalText(node.white)} (White's view)`;
    }
    this.renderStatus();
    this.renderLines();
    // A verdict may have come in for the move on show.
    const label = this.verdict(node)?.id;
    if (label && node.label !== label) { node.label = label; this.renderMoves(); }
    if (!this.talk) this.drawBadge();
  }

  renderStatus() {
    if (this.talk || this.picker) return;
    const { node } = this;
    const talk = this.words();
    if (this.picking) return this.ctx.setStatus('Tap a piece', 'I’ll show what it attacks, protects and is attacked by.', 'turn');
    const v = this.verdict(node);
    const chess = this.chess;
    const turn = chess.isCheckmate() ? 'Checkmate.' : chess.isGameOver() ? 'It’s a draw.' : `${cap(talk.whose(chess.turn()))} move.`;
    const title = node.m ? `${cap(moveWords(node.m))}${v ? `: ${insight.ratingWords(v.id)}` : ''}` : this.info.title;
    const who = node.white === undefined ? 'Thinking…' : chess.isGameOver() ? '' : `${whoIsWinning(node.white, talk)}.`;
    const tone = !v ? '' : v.tone === 'good' ? 'good' : v.id === 'inaccuracy' ? 'turn' : 'bad';
    const sub = this.checking !== null ? `Reviewing the game… ${Math.round(this.checking * 100)}%. The ratings and big moments show up when it’s done.`
      : this.rev && !node.m ? `Reviewed. Step through with ▶, or jump with “Big moment”. ${turn}`
      : `${who} ${turn}${node.m || node.kids.length ? '' : ' Move any piece.'}`.trim();
    this.ctx.setStatus(title, sub, tone);
    const { me } = this.info;
    const names = me ? { [me]: 'You', [me === 'w' ? 'b' : 'w']: 'Them' } : { w: 'White', b: 'Black' };
    this.ctx.setOpening(openingHtml(this.path().map((n) => n.uci), this.root.fen, node.ply, names));
  }

  renderAsk() {
    const over = this.chess.isGameOver();
    for (const b of $('an-ask').children) {
      if (b.dataset.ask === 'why') b.disabled = !this.node.parent;
      else if (b.dataset.ask !== 'piece') b.disabled = over;
      if (b.dataset.ask === 'piece') {
        b.textContent = this.picking ? 'Cancel' : 'Ask about a piece';
        b.classList.toggle('primary', this.picking);
      }
    }
  }

  renderLines() {
    const box = $('an-lines');
    box.hidden = !this.s.lines;
    if (!this.s.lines) return;
    const { seen, fen } = this.node;
    if (!seen) { box.innerHTML = '<p class="note">Looking for the best moves…</p>'; return; }
    const turn = fen.split(' ')[1];
    box.innerHTML = seen.lines.map((l) => {
      const { moves } = insight.playLine(fen, l.line.slice(0, 5));
      if (!moves.length) return '';
      const white = insight.whiteScore(l.score, turn);
      return `<button class="an-line" data-move="${l.move}"><b class="ev ${white >= 0 ? 'w' : 'b'}">${insight.evalText(white)}</b>
        <span><b>${cap(moveWords(moves[0]))}</b><small>${insight.lineSan(fen, moves).join(' ')}</small></span></button>`;
    }).join('') || '<p class="note">The game is over here.</p>';
    const last = seen.lines.length && `<p class="note">${seen.weak ? 'The coach’s own engine' : 'Stockfish'}, ${seen.depth} moves deep. Tap a move to play it.</p>`;
    if (last) box.insertAdjacentHTML('beforeend', last.replace(/(\d+) moves deep/, '$1 half-moves deep'));
  }

  /** What masters play here (js/masters.js). The numbers are fetched the first time they're wanted. */
  renderMasters() {
    const box = $('an-masters');
    $('an-masters-on').checked = this.s.masters;
    box.hidden = !this.s.masters;
    if (!this.s.masters) return;
    if (!mastersLoaded()) {
      box.innerHTML = '<p class="note">Loading the master games…</p>';
      loadMasters().then((ok) => {
        if (ok) { if (this.active && !this.picker) this.renderMasters(); } else box.innerHTML = '<p class="note">Couldn’t load the master games. Check your connection, then switch this off and on.</p>';
      });
      return;
    }
    const html = mastersHtml(this.node.fen, this.info.me);
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  /** Opens a board for looking at what masters play. moves: UCI moves to start from, me: the side to look from. */
  explore({ title = 'Opening explorer', moves = [], me = null } = {}) {
    this.s.masters = true;
    this.open({ title, moves, me, ply: moves.length });
  }

  renderMoves() {
    const nodes = (this.shownNodes = []);
    const button = (n) => {
      const label = this.verdict(n)?.id;
      const mark = label === 'book' || (!label && this.bookOf(n)) ? bookMark : label ? ratingMark(label) : '';
      nodes.push(n);
      return `<button class="mv ${n === this.node ? 'current' : ''} ${n.game ? '' : 'try'}" data-n="${nodes.length - 1}">${n.m.san}${mark}</button>`;
    };
    const number = (n) => Number(n.parent.fen.split(' ')[5]);
    /** A try, in one run of text, with tries inside it in brackets. */
    const run = (n, first = true) => {
      let out = '';
      for (let k = n; k; k = k.kids[0]) {
        if (k.m.color === 'w') out += `<span class="num">${number(k)}.</span>`;
        else if (first) out += `<span class="num">${number(k)}…</span>`;
        first = false;
        out += button(k);
        if (k !== n) for (const other of k.parent.kids.slice(1)) { out += `<span class="num">(</span>${run(other)}<span class="num">)</span>`; first = true; }
      }
      return out;
    };
    let html = '';
    let open = false;  // is a row waiting for Black's move?
    for (let n = this.root; n.kids.length; n = n.kids[0]) {
      const k = n.kids[0];
      if (k.m.color === 'w') html += `<span class="num">${number(k)}.</span>${button(k)}`;
      else html += `${open ? '' : `<span class="num">${number(k)}.</span><span class="mv gap">…</span>`}${button(k)}`;
      open = k.m.color === 'w';
      const tries = n.kids.slice(1);
      if (tries.length) {
        if (open) html += '<span></span>';
        html += tries.map((t) => `<div class="variation">${run(t)}</div>`).join('');
        open = false;
      }
    }
    if (open) html += '<span></span>';
    const el = $('an-moves');
    el.innerHTML = html;
    const cur = el.querySelector('.current');
    if (cur) {
      // Scroll only the list: scrollIntoView would also move the page on phones.
      const top = cur.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + cur.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + cur.offsetHeight - el.clientHeight;
    }
    const hasGame = Boolean(this.root.kids.find((k) => k.game));
    const some = (n) => n.kids.some((k) => !k.game || some(k));
    $('an-clear').hidden = !some(this.root);
    $('an-clear').textContent = hasGame ? 'Remove my tries' : 'Start over';
  }

  /** The lesson and puzzles from this game, or the way to get them for a game that was pasted in. */
  renderPuzzles() {
    const box = $('an-puzzles');
    const { id, pasted, me } = this.info;
    const plies = this.mainLine().length - 1;
    const lesson = id && plies >= MIN_PLIES ? this.ctx.lesson(id) : null;
    let html = '';
    if (lesson && (lesson.found || lesson.progress !== null)) html = lessonHtml(lesson);
    else if (lesson && pasted) {
      html = me ? '<button class="btn wide" data-make>Make puzzles from my moves</button><p class="note">The coach goes through your moves and turns the chances you missed and the moves that cost you into puzzles.</p>'
        : '<p class="note">Was this your game? Choose your side under “Which side are you?”, and the coach can make puzzles from your moves.</p>';
    }
    box.hidden = !html;
    if (this.puzzlesShown === html) return;
    this.puzzlesShown = html;
    box.innerHTML = html;
  }

  /** The engine found something in a finished game, or got further with it. */
  lessonChanged() { if (this.active && !this.picker) this.renderPuzzles(); }

  /** Hands a pasted game to the coach, as one the player played. */
  makePuzzles() {
    const { id, pasted, me } = this.info;
    if (!id || !pasted || !me) return;
    const won = { '1-0': 'w', '0-1': 'b' }[pasted.result];
    this.ctx.gameOver({
      id, startFen: this.root.fen, moves: this.mainLine().slice(1).map((n) => n.uci), color: me,
      vs: (me === 'w' ? pasted.black : pasted.white) || 'someone',
      result: won ? (won === me ? 'win' : 'loss') : pasted.result === '1/2-1/2' ? 'draw' : undefined,
    });
    this.renderPuzzles();
  }

  renderCheck() {
    this.renderPuzzles();
    const line = this.mainLine();
    const busy = this.checking !== null;
    if (busy) this.renderStatus();  // it shows how far the review is
    const done = Boolean(this.rev) && !busy;
    $('an-check').hidden = line.length < 3 || done;
    $('an-check').disabled = busy;
    $('an-check').textContent = busy ? `Reviewing… ${Math.round(this.checking * 100)}%` : 'Review this game';
    $('an-big').hidden = !done;
    const box = $('an-report');
    box.hidden = !done;
    if (!done) return;
    const { me } = this.info;
    const who = (c) => (!me ? (c === 'w' ? 'White' : 'Black') : c === me ? 'You' : 'Them');
    const moveText = (n) => `${Number(n.parent.fen.split(' ')[5])}${n.m.color === 'w' ? '.' : '…'} ${n.m.san}`;
    const x = (n) => (n.ply / (line.length - 1)) * 100;
    const pts = line.map((n) => `${x(n)},${100 - insight.whiteShare(n.white)}`).join(' ');
    const bigs = (this.bigShown = this.bigs());
    // One row per rating that came up, with how often each side played it.
    const counts = tally(line.slice(1).map((n) => ({ m: n.m, rating: n.rating })));
    const first = me === 'b' ? 'b' : 'w', second = first === 'w' ? 'b' : 'w';
    const rows = RATING_ORDER.filter((id) => counts.w[id] || counts.b[id]).map((id) => `<tr class="tone-${insight.RATINGS[id].tone}">
      <th scope="row">${ratingMark(id)}<span>${insight.RATINGS[id].name}<small>${insight.RATINGS[id].plain}</small></span></th>
      <td>${counts[first][id] || 0}</td><td>${counts[second][id] || 0}</td></tr>`).join('');
    box.innerHTML = `<h3>Game review</h3>
      <div class="graph-wrap"><svg class="graph" id="an-graph" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Who was winning, move by move">
        <rect width="100" height="100" class="graph-bg"/><polygon points="0,100 ${pts} 100,100" class="graph-white"/><line x1="0" y1="50" x2="100" y2="50" class="graph-mid"/></svg>
        ${bigs.map((n) => `<i class="graph-dot tone-${insight.RATINGS[n.rating]?.tone || 'good'}" style="left:${x(n)}%;top:${100 - insight.whiteShare(n.white)}%"></i>`).join('')}</div>
      <table class="rv-table"><thead><tr><td></td><th scope="col">${who(first)}</th><th scope="col">${who(second)}</th></tr></thead><tbody>${rows}</tbody></table>
      ${bigs.length ? `<div class="moments-title">Big moments (tap one to go there)</div><div class="moments">${bigs.map((n, i) => {
        const t = this.tacticAt(n);
        const tone = insight.RATINGS[n.rating]?.tone || 'good';
        return `<button class="moment tone-${tone}" data-i="${i}">${n.rating ? ratingIcon(n.rating, 14) : ''}<span>${moveText(n)}<small>${[who(n.m.color), insight.RATINGS[n.rating]?.big && insight.RATINGS[n.rating].name, t && tacticShort(t.skill)].filter(Boolean).join(' · ')}</small></span></button>`;
      }).join('')}</div>` : '<p class="note">A quiet game: no big moments either way.</p>'}
      ${this.skillsHtml()}`;
  }

  /** A skill's count toward being earned in games, as a row: its name, a bar and "3 of 10". */
  skillRow(row, plus = 0) {
    const n = Math.min(row.n, row.goal);
    return `<div class="land-row ${row.earned ? 'earned' : ''}"><span class="skill-badge" data-skill="${row.id}"></span>
      <b>${esc(row.name)}${plus ? ` <span class="chip good">+${plus}</span>` : ''}</b>
      <span class="land-bar" role="img" aria-label="${row.n} of ${row.goal}"><i style="width:${(n / row.goal) * 100}%"></i></span>
      <span class="land-n">${row.earned ? `★ Earned · ${row.n}` : `${row.n} of ${row.goal}`}</span></div>`;
  }

  /** The tactics landed in this game, and how far each skill has come. */
  skillsHtml() {
    const { me, pasted, id, mine } = this.info;
    const side = this.countedSide();
    const rows = this.ctx.learn.landed();
    const all = `<details class="land-all"><summary>All skills from games</summary>${rows.map((r) => this.skillRow(r)).join('')}
      <p class="note">Land a tactic ${rows[0].goal} times in your own games and you earn its skill. Each one counts when the move worked: you came out ahead, or it was checkmate.</p></details>`;
    if (!side) {
      const why = pasted && !me ? 'Was this your game? Choose your side under “Which side are you?”, and the tactics you landed count toward your skills.'
        : id && mine && me === mine ? 'The tactics you land count toward your skills once the game is over.' : '';
      return why ? `<h3>Skills from this game</h3><p class="note">${why}</p>${all}` : '';
    }
    const here = {};
    for (const t of this.rev.tactics) if (t.color === side) here[t.skill] = (here[t.skill] || 0) + 1;
    const got = rows.filter((r) => here[r.id]);
    const earned = got.filter((r) => this.rev.earned.includes(r.id));
    return `<h3>Skills from this game</h3>
      ${earned.map((r) => `<p class="land-earned" role="status">★ Skill earned: <b>${esc(r.name)}</b>. You’ve landed it ${r.n} times in your games.</p>`).join('')}
      ${got.length ? got.map((r) => this.skillRow(r, here[r.id])).join('') : '<p class="note">No tactics landed this time. Forks, pins, skewers and checkmates you land in your games count here.</p>'}
      ${all}`;
  }

  /** The card about the move on the board: its rating in words, the tactic it landed, and a way to hear why. */
  renderMove() {
    const box = $('an-move');
    const n = this.node;
    const v = this.rev && n.game && n.m ? this.verdict(n) : null;
    box.hidden = !v;
    this.renderBig();
    if (!v) return;
    const { me } = this.info;
    const t = this.tacticAt(n);
    const mover = !me ? (n.m.color === 'w' ? 'White' : 'Black') : n.m.color === me ? 'You' : 'They';
    const best = n.parent.seen?.lines[0];
    const better = v.tone === 'bad' && best && best.move !== n.uci ? insight.playLine(n.parent.fen, [best.move]).moves[0] : null;
    let landed = '';
    if (t) {
      const count = this.landCount(t);
      landed = `<p class="landed"><span class="skill-badge" data-skill="${t.skill}"></span><span>${mover} landed <b>${tacticWords(t.skill)}</b>.${count ? ` ${esc(skill(t.skill).name)}: <b>${count.n} of ${count.goal}</b>${count.n === count.goal ? ' <b>★ Skill earned</b>' : ''}` : ''}</span></p>`;
    }
    box.className = `card an-move tone-${v.tone}`;
    box.innerHTML = `<div class="an-move-head"><span class="rating-big tone-${v.tone} ${v.id}">${ratingIcon(v.id, 26)}</span>
        <div><b>${v.label}</b><small>${cap(v.plain)} · ${mover === 'You' ? 'your' : mover === 'They' ? 'their' : `${mover}’s`} move ${Number(n.parent.fen.split(' ')[5])}, ${esc(n.m.san)}</small></div></div>
      <p>${v.what.replace(/^You gave/, mover === 'You' ? 'You gave' : `${mover} gave`)}${better ? ` The engine liked <b>${esc(better.san)}</b> better.` : ''}</p>
      ${landed}
      <button class="btn wide" data-why>${v.tone === 'bad' ? 'Show me why' : 'Show me the idea'}</button>`;
  }

  /** The buttons that jump between big moments. */
  renderBig() {
    const bigs = this.bigs();
    let at = this.node;
    while (!at.game) at = at.parent;
    $('an-big-prev').disabled = !bigs.some((n) => n.ply < at.ply || (n === at && this.node !== at));
    $('an-big-next').disabled = !bigs.some((n) => n.ply > at.ply);
  }

  renderTalk() {
    const { talk } = this;
    if (!talk) return;
    $('an-talk-title').textContent = talk.title;
    // Only what has been said so far, so nothing is given away.
    talk.seen = Math.max(talk.seen ?? 0, talk.i);
    $('an-says').innerHTML = talk.steps.slice(0, talk.seen + 1).map((s, i) => `<button class="say ${i === talk.i ? 'now' : ''}" data-i="${i}">${esc(s.text)}</button>`).join('');
    const box = $('an-says');
    const now = box.querySelector('.now');
    if (now) box.scrollTop = now.offsetTop - box.offsetTop - Math.max(0, box.clientHeight - now.offsetHeight) / 2;
    $('an-talk-prev').disabled = talk.i <= 0;
    $('an-talk-next').disabled = talk.i >= talk.steps.length - 1;
    const atEnd = talk.i >= talk.steps.length - 1;
    $('an-talk-play').textContent = talk.playing ? 'Pause' : atEnd ? 'Again' : 'Play';
    const at = talk.boards[Math.max(0, talk.i)];
    $('an-talk-explore').hidden = !at.from || !at.moves.length || talk.playing;
  }

  onKey(e) {
    if (this.picker) return;
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d && !e.shiftKey) {
      e.preventDefault();
      if (this.talk) this.stepTalk(d);
      else if (d < 0) this.back();
      else this.forward();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && this.rev && !this.talk) {
      e.preventDefault();
      this.goBig(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Escape') {
      if (this.picking) this.pickPiece(false);
      else this.stopTalk();
    }
  }

  // ----- Taps -----

  bind() {
    const on = (id, fn) => $(id).addEventListener('click', fn);
    $('an-ask').innerHTML = ASK.map(([id, label]) => `<button class="btn" data-ask="${id}">${label}</button>`).join('') + '<button class="btn" data-ask="piece">Ask about a piece</button>';
    on('an-ask', (e) => {
      const kind = e.target.closest('button')?.dataset.ask;
      if (kind === 'piece') this.pickPiece(!this.picking);
      else if (kind) this.ask(kind);
    });
    $('an-ai').addEventListener('submit', (e) => {
      e.preventDefault();
      const question = $('an-ai-q').value.trim();
      if (question && !$('an-ai-send').disabled) this.askAI(question);
    });
    on('an-mic', () => this.toggleMic());
    on('an-start', () => this.toStart());
    on('an-prev', () => this.back());
    on('an-next', () => this.forward());
    on('an-end', () => this.toEnd());
    on('an-flip', () => { this.flipped = !this.flipped; this.renderAll(); this.save(); });
    on('an-lines', (e) => {
      const move = e.target.closest('[data-move]')?.dataset.move;
      if (!move) return;
      this.go(this.add(this.node, move), { sound: true });
    });
    on('an-moves', (e) => {
      const btn = e.target.closest('[data-n]');
      if (btn) this.go(this.shownNodes[btn.dataset.n]);
    });
    on('an-clear', () => this.clearTries());
    on('an-check', () => this.checkGame());
    on('an-big-prev', () => this.goBig(-1));
    on('an-big-next', () => this.goBig(1));
    on('an-move', (e) => { if (e.target.closest('[data-why]')) this.ask('why'); });
    on('an-report', (e) => {
      const m = e.target.closest('.moment');
      if (m) return this.go(this.bigShown[m.dataset.i]);
      const graph = e.target.closest('#an-graph');
      if (!graph) return;
      const r = graph.getBoundingClientRect();
      const line = this.mainLine();
      this.go(line[Math.round(((e.clientX - r.left) / r.width) * (line.length - 1))]);
    });
    on('an-talk-prev', () => this.stepTalk(-1));
    on('an-talk-next', () => this.stepTalk(1));
    on('an-talk-play', () => this.toggleTalk());
    on('an-talk-done', () => this.stopTalk());
    on('an-talk-explore', () => this.exploreFromTalk());
    on('an-says', (e) => {
      const btn = e.target.closest('.say');
      if (btn && this.talk) this.stepTalk(Number(btn.dataset.i) - this.talk.i);
    });
    on('an-voice', () => {
      this.s.voice = !this.s.voice;
      if (!this.s.voice) speech.stop();
      this.ctx.save();
      this.renderAll();
    });
    on('an-pace', (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (!v) return;
      this.s.pace = v;
      this.ctx.save();
      this.renderAll();
    });
    on('an-masters', (e) => {
      const move = e.target.closest('[data-move]')?.dataset.move;
      if (move) this.go(this.add(this.node, move), { sound: true });
    });
    $('an-masters-on').addEventListener('change', (e) => {
      this.s.masters = e.target.checked;
      this.ctx.save();
      this.renderMasters();
    });
    $('an-lines-on').addEventListener('change', (e) => {
      this.s.lines = e.target.checked;
      this.ctx.save();
      this.renderAll();
    });
    on('an-side', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      this.info.me = btn.dataset.v || null;
      if (this.info.me) this.flipped = this.info.me === 'b';
      this.countTactics();  // a pasted game's tactics count once it has a side
      this.renderAll();
      this.save();
    });
    on('an-puzzles', (e) => {
      if (e.target.closest('[data-make]')) return this.makePuzzles();
      const btn = e.target.closest('[data-lesson]');
      if (btn) this.ctx.tryAgain(btn.dataset.lesson, 'analysis');
    });
    on('an-other', () => this.showPicker(true));
    on('an-close', () => this.showPicker(false));
    on('an-empty', () => this.open({ title: 'New board' }));
    on('an-picker', (e) => {
      const btn = e.target.closest('[data-open]');
      if (!btn) return;
      if (btn.dataset.open === 'mine') {
        const g = this.games[btn.dataset.i];
        g.onOpen?.();
        return this.open({ ...g, me: g.color });
      }
      const g = FAMOUS[btn.dataset.i];
      const chess = new Chess();
      this.open({ title: `${g.white} against ${g.black}, ${g.year}`, moves: g.moves.split(' ').map((s) => uci(chess.move(s))) });
    });
    $('an-paste').addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        this.openText($('an-text').value);
        $('an-text').value = '';
        $('an-text').blur();
      } catch (err) {
        console.warn(err);
        $('an-error').textContent = /real\.|no moves/.test(err.message) ? err.message : 'I couldn’t read that as a game or a position. Paste a whole PGN or FEN.';
      }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.talk?.playing) this.stepTalk(0); });
    loadOpenings();
  }
}
