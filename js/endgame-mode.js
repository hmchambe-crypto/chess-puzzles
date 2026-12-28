// Endgame practice: a page to choose an endgame, and the lesson on the board.
//
// A lesson has three steps: watch the method, practice it with help, then a
// test with no help. An endgame that passes its test is "known", and comes back
// after 1, 3, 7 and 21 days (see endgameTested in js/learn.js). The lessons and
// the rules of practice are in js/endgames.js.
//
// The other side always plays the best defence, from tablebases worked out on
// the device (js/endgame-tb.js), so all of this works offline.

import { Chess } from './vendor/chess.js';
import { ENDGAMES, GROUPS, answer, bestMove, endgameById, judge, look, moveFor, movesLeft, over, pick, readDemo, spot } from './endgames.js';
import { BANDS, bandOf } from './study.js';
import { colorName, drawGame, lastMove, wait } from './chess-util.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const STAGES = [['watch', 'Watch'], ['practice', 'Practice'], ['test', 'Test']];
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const arrow = (m, color = 'blue') => ({ from: m.from, to: m.to, color });
const readTime = (text) => Math.max(1500, 900 + text.length * 55);
/** "3. Bc4" or "3... Bc5", counting from the lesson's first move. */
const numbered = (san, i, blackFirst) => { const n = i + (blackFirst ? 1 : 0); return `${Math.floor(n / 2) + 1}${n % 2 ? '...' : '.'} ${san}`; };
/** The outline of a square on the board, as four arrows. */
const boxShapes = (box) => (box ? box.map((sq, i) => ({ from: sq, to: box[(i + 1) % box.length], color: 'orange' })) : []);

// ---------- The tablebases ----------

const KEEP = 'endgame-tables-v1';  // change the name when the tables' layout changes
const SLOW = ['KRRK'];             // tables worth keeping on the device, because they take seconds to work out

/** Something kept on the device between visits. Never fails: without storage it just isn't kept. */
function kept(name, value) {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(KEEP, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('tables');
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        try {
          const store = open.result.transaction('tables', value ? 'readwrite' : 'readonly').objectStore('tables');
          const ask = value ? store.put(value, name) : store.get(name);
          ask.onsuccess = () => resolve(value ? true : ask.result || null);
          ask.onerror = () => resolve(null);
        } catch { resolve(null); }
      };
    } catch { resolve(null); }
  });
}

class Tablebase {
  constructor() {
    this.tables = {};
    this.waiting = new Map();  // table name -> promise
  }

  /** Resolves once these tables are ready. The ones asked for together are worked out together. */
  need(names) {
    const fresh = names.filter((name) => !this.waiting.has(name));
    if (fresh.length) {
      const job = this.get(fresh);
      for (const name of fresh) this.waiting.set(name, job);
    }
    return Promise.all(names.map((name) => this.waiting.get(name)));
  }

  has(name) { return Boolean(this.tables[name]); }

  async get(names) {
    const todo = [];
    for (const name of names) {
      const saved = SLOW.includes(name) ? await kept(name) : null;
      if (saved?.data?.length) this.tables[name] = saved;
      else todo.push(name);
    }
    if (!todo.length) return;
    for (const tb of await this.work(todo)) {
      this.tables[tb.name] = tb;
      if (SLOW.includes(tb.name)) kept(tb.name, tb);
    }
  }

  /** Works tables out in a worker, or here where workers don't load. */
  work(names) {
    const inline = async () => {
      const { build, inOrder } = await import('./endgame-tb.js');
      const built = {};
      for (const name of inOrder(names)) {
        built[name] = build(name, built);
        await wait(0);
      }
      return names.map((name) => built[name]);
    };
    return new Promise((resolve) => {
      let worker;
      try {
        worker = new Worker(new URL('./endgame-worker.js', import.meta.url), { type: 'module' });
      } catch {
        return resolve(inline());
      }
      const done = (result) => { worker.terminate(); resolve(result); };
      worker.onerror = () => done(inline());
      worker.onmessage = (e) => done(e.data.error ? inline() : e.data.tables);
      worker.postMessage({ names });
    });
  }
}

// ---------- The mode ----------

export class EndgameMode {
  /** ctx also has: gameRating() -> { rating }, openLesson(), openPage(), restBoard(). */
  constructor(ctx) {
    this.ctx = ctx;
    this.tb = new Tablebase();
    this.l = null;  // the lesson that is open
    this.bind();
  }

  get learn() { return this.ctx.learn; }
  get band() { return bandOf(this.ctx.gameRating().rating); }

  // ---------- What to do next ----------

  /** Known endgames that are due to be tested again. */
  due() {
    return this.learn.endgamesDue().filter((id) => endgameById(id));
  }

  /** { kind: 'due', count }, { kind: 'lesson', e } the next one to learn, or null when all are known for now. */
  nextUp() {
    const due = this.due();
    if (due.length) return { kind: 'due', count: due.length };
    const open = ENDGAMES.filter((e) => this.learn.endgame(e.id).st < 3);
    const e = open.find((x) => x.band <= this.band) || open[0];
    return e ? { kind: 'lesson', e } : null;
  }

  /** One line about what's next, for the cards on Today and Practice. */
  nextNote() {
    const next = this.nextUp();
    if (!next) return 'All known for now. They come back when they’re due.';
    if (next.kind === 'due') return `${many(next.count, 'endgame')} to play again`;
    const { st } = this.learn.endgame(next.e.id);
    return `${st ? 'Next' : 'Start with'}: ${next.e.name.replace(/^[A-Z]/, (c) => c.toLowerCase())}`;
  }

  // ---------- The page ----------

  enterPage() {
    $('endgames-panel').hidden = false;
    this.renderPage();
    // The tables are worked out while the page is being read: the quick ones first.
    const names = [...new Set(ENDGAMES.map((e) => e.table))];
    this.tb.need(names.filter((name) => !SLOW.includes(name))).then(() => this.tb.need(names));
  }

  leavePage() {
    $('endgames-panel').hidden = true;
  }

  statusOf(e) {
    const l = this.learn.endgame(e.id);
    if (l.st === 3) return l.due <= Date.now() ? 'Ready to play again' : `Known. Comes back ${this.learn.endgameComesBack(e.id)}`;
    if (l.st === 2) return 'Practiced. Next: the test';
    if (l.st === 1) return 'Watched. Next: practice';
    return e.what;
  }

  renderPage() {
    const { band } = this;
    const next = this.nextUp();
    const nextCard = !next ? '<div class="card result"><b>All caught up</b><span>Every endgame here is known for now. They come back when they’re due.</span></div>'
      : next.kind === 'due' ? `<div class="card today-game ol-next"><span><b>${many(next.count, 'endgame')} to play again</b><small>A fresh position each time, so it sticks.</small></span><button class="btn primary" data-do="review">Start</button></div>`
      : `<div class="card today-game ol-next"><span><b>${this.learn.endgame(next.e.id).st ? 'Next' : 'Start here'}: ${esc(next.e.name)}</b><small>${esc(next.e.what)}</small></span><button class="btn primary" data-do="lesson" data-id="${next.e.id}">Go</button></div>`;
    const row = (e) => {
      const { st } = this.learn.endgame(e.id);
      const later = e.band > band && !st;
      return `<button class="skill-row ${later ? 'ol-later' : ''}" data-do="lesson" data-id="${e.id}">
        <span><b>${esc(e.name)}</b><small>${esc(later ? `Suggested from ${BANDS[e.band].from}. ${e.what}` : this.statusOf(e))}</small></span>
        <span class="ol-dots" role="img" aria-label="${st} of 3 steps done">${[1, 2, 3].map((n) => `<i class="${st >= n ? 'on' : ''}"></i>`).join('')}</span></button>`;
    };
    $('endgames-panel').innerHTML = `
      ${nextCard}
      ${GROUPS.map((g) => `<div class="card"><h3>${g.name}</h3><p class="note eg-group">${g.note}</p>
        ${ENDGAMES.filter((e) => e.group === g.id).map(row).join('')}</div>`).join('')}
      <p class="note">Each endgame: watch the method, practice it with help, then pass a test with no help. Known endgames come back after 1, 3, 7 and 21 days, with new positions each time.</p>
      <p class="note">The other side always finds the best defence, and a move is only called a mistake when it really gives the result away. It all works offline.</p>`;
    document.querySelector('.panel').scrollTop = 0;
    this.ctx.setStatus('Endgames', 'How to finish a won game, and how to save a lost one.', '');
    this.ctx.restBoard();
  }

  // ---------- A lesson on the board ----------

  /** Gets a lesson ready. stage: 'watch', 'practice' or 'test'; left out, it carries on where the lesson was left. */
  begin(id, stage = null) {
    const e = endgameById(id);
    if (!e) return false;
    const { st } = this.learn.endgame(id);
    this.l = { e, demo: readDemo(e), run: 0 };
    this.setStage(stage || (st === 0 ? 'watch' : st === 1 ? 'practice' : 'test'));
    return true;
  }

  enterLesson() {
    $('endgame-panel').hidden = false;
    if (this.l) this.render();
  }

  leaveLesson() {
    if (this.l) this.l.run++;
    $('endgame-panel').hidden = true;
    const { board } = this.ctx;
    board.setAutoShapes([]);
    board.setInteractive(false);
    board.setMarks({ wrong: [], right: [], hint: [] });
  }

  setStage(stage) {
    const { l } = this;
    const { board } = this.ctx;
    l.run++;
    Object.assign(l, { stage, done: false, said: '', warn: '', ask: '', result: null, n: 0, playing: false, loading: false });
    board.clearUserShapes();
    board.setAutoShapes([]);
    board.setInteractive(false);
    if (stage === 'watch') {
      l.ply = 0;
      l.chess = new Chess(l.demo.fen);
      board.setOrientation(l.demo.view);
      drawGame(board, l.chess, null, { wrong: [], right: [] });
      this.watch();
    } else this.newRound();
  }

  // ----- Watch -----

  told(i) {
    const m = this.l.demo.moves[i];
    const black = this.l.demo.fen.split(' ')[1] === 'b';
    return `<b>${numbered(m.san, i, black)}</b>${m.note ? ` ${esc(m.note)}` : ''}`;
  }

  forward() {
    const { l } = this;
    const m = l.demo.moves[l.ply];
    const played = l.chess.move(m.san);
    this.ctx.playSound(played);
    l.said = this.told(l.ply);
    l.ply += 1;
    drawGame(this.ctx.board, l.chess, played, { wrong: [], right: [] });
    this.ctx.board.setAutoShapes(boxShapes(m.box));
  }

  back() {
    const { l } = this;
    if (!l.ply) return;
    l.chess.undo();
    l.ply -= 1;
    l.said = l.ply ? this.told(l.ply - 1) : '';
    drawGame(this.ctx.board, l.chess, lastMove(l.chess), { wrong: [], right: [] });
    this.ctx.board.setAutoShapes(boxShapes(l.ply ? l.demo.moves[l.ply - 1].box : null));
  }

  async watch() {
    const { l } = this;
    const { board } = this.ctx;
    const run = ++l.run;
    const on = () => this.l === l && l.run === run;
    const { moves } = l.demo;
    l.playing = true;
    this.render();
    await wait(l.ply ? 300 : readTime(l.e.idea));
    while (on() && l.ply < moves.length) {
      board.setAutoShapes([...boxShapes(l.ply ? moves[l.ply - 1].box : null), arrow(moves[l.ply])]);
      await wait(700);
      if (!on()) return;
      this.forward();
      this.render();
      await wait(readTime(moves[l.ply - 1].note) + board.showLeft());
    }
    if (on()) this.watched();
  }

  watched() {
    const { l } = this;
    l.playing = false;
    l.done = true;
    this.learn.endgameSeen(l.e.id, 1);
    this.render();
  }

  stepWatch(d) {
    const { l } = this;
    l.run++;
    l.playing = false;
    if (d > 0 && l.ply < l.demo.moves.length) this.forward();
    else if (d < 0) { this.back(); l.done = false; }
    if (l.ply >= l.demo.moves.length) return this.watched();
    this.render();
  }

  // ----- Practice and the test -----

  /** How many positions a stage has: the test of a pawn lesson is a few short ones. */
  rounds() {
    return this.l.stage === 'test' ? this.l.e.rounds : 1;
  }

  /** Puts a fresh position on the board. */
  async newRound() {
    const { l } = this;
    const { board } = this.ctx;
    const run = ++l.run;
    board.setInteractive(false);
    board.setAutoShapes([]);
    Object.assign(l, { done: false, result: null, warn: '', said: '', ask: '', stuck: null, hinted: false });
    if (!this.tb.has(l.e.table)) {
      l.loading = true;
      this.render();
      await this.tb.need([l.e.table]);
      if (this.l !== l || l.run !== run) return;
      l.loading = false;
    }
    const { tables } = this.tb;
    // Not the position that was just played.
    let round = pick(l.e, tables, l.stage, l.n + (l.offset ||= Math.floor(Math.random() * 2)));
    if (round.fen === l.round?.fen) round = pick(l.e, tables, l.stage, l.n + l.offset);
    Object.assign(l, { round, chess: new Chess(round.fen), made: 0, held: 0, seen: new Map([[spot(round.fen), 1]]), tookBack: false });
    board.setOrientation(round.you);
    drawGame(board, l.chess, null, { wrong: [], right: [] });
    this.turn();
  }

  goalText() {
    const { round } = this.l;
    const you = `You are ${colorName(round.you)}`;
    if (round.goal === 'mate') return `${you}. Checkmate the king.`;
    if (round.goal === 'promote') return `${you}. Get your pawn to the last row and make a queen.`;
    return `${you}, with only your king. Stop the pawn: a draw is all you need.`;
  }

  /** Whoever is to move: the learner is asked, the other side answers. */
  turn() {
    const { l } = this;
    const { board } = this.ctx;
    const { tables } = this.tb;
    const end = over(tables, l.round, l.chess.fen(), l);
    if (end) return this.finish(end);
    l.info = look(tables, l.chess.fen());
    if (l.info.turn === l.round.you) {
      board.setInteractive(true);
      return this.render();
    }
    const run = l.run;
    board.setInteractive(false);
    this.render();
    wait(550 + board.showLeft()).then(() => {
      if (this.l !== l || l.run !== run) return;
      const m = answer(tables, l.round, l.info, new Set(l.seen.keys()));
      this.play(m);
      this.turn();
    });
  }

  /** Plays a move on the board. */
  play(m) {
    const { l } = this;
    const played = l.chess.move({ from: m.from, to: m.to, promotion: m.promotion || undefined });
    this.ctx.playSound(played);
    const at = spot(l.chess.fen());
    l.seen.set(at, (l.seen.get(at) || 0) + 1);
    this.ctx.board.setAutoShapes([]);
    drawGame(this.ctx.board, l.chess, played, { wrong: [], right: [] });
    return played;
  }

  destsFor(sq) {
    const { l } = this;
    if (!l || l.stage === 'watch' || l.done || l.stuck || l.loading || l.info?.turn !== l.round?.you) return [];
    return l.info.moves.filter((m) => m.from === sq).map((m) => m.to);
  }

  onMove(from, to) {
    const { l } = this;
    if (!l || l.stage === 'watch' || l.done || l.stuck || l.info?.turn !== l.round.you) return;
    const m = moveFor(l.info, from, to);
    if (!m) return;
    const verdict = judge(this.tb.tables, l.round, l.info, m);
    l.ask = '';
    l.warn = '';
    l.said = '';
    l.hinted = false;
    this.play(m);
    l.made += 1;
    if (l.round.you !== l.round.strong) l.held += 1;
    if (verdict.kind === 'bad') return this.mistake(m, verdict);
    if (verdict.kind === 'slow' && l.stage === 'practice') {
      l.said = `Still winning, but that gave the king room: checkmate was ${many(verdict.was, 'move')} away, and now it is ${verdict.left}.`;
    }
    this.turn();
  }

  /** The words for a move that gave the result away. */
  whyBad(m, v) {
    const their = colorName(this.l.round.you === 'w' ? 'b' : 'w');
    if (v.why === 'stalemate') return `<b>${m.san}</b> is stalemate. ${their}’s king has no move and isn’t in check, so the game is a draw. Before each move, make sure the king still has a square to go to.`;
    if (v.why === 'hangs') return `<b>${m.san}</b> leaves your ${v.piece} where the king can take it.`;
    if (v.why === 'loses') return `<b>${m.san}</b> lets the pawn through${v.answer ? `: after <b>${v.answer.san}</b> you can’t stop it any more` : ''}.`;
    return `<b>${m.san}</b> lets the win slip${v.answer ? `: after <b>${v.answer.san}</b> it is a draw with best play` : ''}.`;
  }

  mistake(m, verdict) {
    const { l } = this;
    const { board } = this.ctx;
    board.setInteractive(false);
    board.setMarks({ wrong: [m.to], right: [] });
    this.ctx.playEvent('wrong', 200);
    l.warn = this.whyBad(m, verdict);
    if (l.stage === 'test') {
      if (verdict.better) l.warn += ` The move was <b>${verdict.better.san}</b>.`;
      return this.finish({ ok: false, why: 'mistake' });
    }
    // Practice: their answer is shown, and the move can be taken back.
    l.stuck = verdict;
    if (verdict.answer) board.setAutoShapes([arrow(verdict.answer, 'orange')]);
    this.render();
  }

  takeBack() {
    const { l } = this;
    if (!l.stuck) return;
    const at = spot(l.chess.fen());
    l.seen.set(at, (l.seen.get(at) || 1) - 1);
    l.chess.undo();
    l.made -= 1;
    if (l.round.you !== l.round.strong) l.held -= 1;
    l.stuck = null;
    l.tookBack = true;
    l.warn = '';
    l.ask = 'Try another move.';
    this.ctx.board.setAutoShapes([]);
    drawGame(this.ctx.board, l.chess, lastMove(l.chess), { wrong: [], right: [] });
    this.turn();
  }

  hint() {
    const { l } = this;
    if (l.stage !== 'practice' || l.done || l.stuck || l.info?.turn !== l.round.you) return;
    const best = bestMove(l.info, l.round.you === l.round.strong);
    if (!best) return;
    l.hinted = true;
    this.ctx.board.setAutoShapes([arrow(best)]);
    this.render();
  }

  /** A round is over. end: see over() in js/endgames.js, or { ok: false, why: 'mistake' }. */
  finish(end) {
    const { l, learn } = this;
    const { round, e } = l;
    this.ctx.board.setInteractive(false);
    l.ask = '';
    let ok = end.ok, text;
    if (end.why === 'mate' && ok) {
      text = `Checkmate in ${many(l.made, 'move')}. ${l.made <= round.best ? 'That is the fastest there is.' : `The fastest takes ${round.best}.`}`;
      if (l.stage === 'test' && l.made > round.allowed) {
        ok = false;
        text = `Checkmate, but it took ${many(l.made, 'move')}. The test allows ${round.allowed} here, and the fastest takes ${round.best}. In a real game, 50 moves without a capture is a draw.`;
      }
    } else if (end.why === 'queen') text = 'The pawn made it. With a new queen, the rest is the king and queen checkmate.';
    else if (end.why === 'stalemate' && ok) text = 'Stalemate: you have no move and you’re not in check. A draw, and half a point saved.';
    else if (end.why === 'taken' && ok) text = 'You took the pawn. With only the kings left, it’s a draw.';
    else if (ok) text = 'They can’t get through. It’s a draw.';
    else text = '';
    l.done = true;
    l.n += 1;
    const last = l.n >= this.rounds() || !ok;
    if (l.stage === 'practice') {
      if (ok) learn.endgameSeen(e.id, 2);
      l.result = { ok, text, last: true };
      if (ok) this.ctx.playEvent('solved', 300);
    } else {
      l.result = { ok, text, last };
      if (last) {
        const was = learn.endgame(e.id).st;
        learn.endgameTested(e.id, ok);
        l.result.text = ok ? `${text} Test passed. It comes back ${learn.endgameComesBack(e.id)}, to make sure it has stuck.`
          : `${text} ${was === 3 ? 'It comes back tomorrow.' : 'Pass the test once without a mistake and it counts as known.'}`.trim();
        this.ctx.playEvent(ok ? 'solved' : 'draw', 300);
      }
    }
    this.render();
  }

  /** The next endgame that isn't known yet, after this one. */
  nextLesson() {
    const at = ENDGAMES.indexOf(this.l.e);
    const rest = [...ENDGAMES.slice(at + 1), ...ENDGAMES.slice(0, at)].filter((e) => this.learn.endgame(e.id).st < 3);
    return rest.find((e) => e.band <= this.band) || rest[0] || null;
  }

  render() {
    const { l } = this;
    if (!l || $('endgame-panel').hidden) return;
    const { e } = l;
    const { st } = this.learn.endgame(e.id);
    const at = STAGES.findIndex(([id]) => id === l.stage);

    let sub, tone = 'turn';
    if (l.stage === 'watch') sub = l.done ? 'That’s the method. Now try it yourself.' : 'Watch the moves and read why each one is played.';
    else if (l.loading) sub = 'Setting up the positions…';
    else if (l.result) { sub = l.result.ok ? 'Done.' : 'Not this time.'; tone = l.result.ok ? 'good' : 'bad'; }
    else {
      const { round } = l;
      const count = this.rounds() > 1 ? `Position ${l.n + 1} of ${this.rounds()}. ` : '';
      const moves = round.goal !== 'mate' ? ''
        : l.stage === 'test' ? ` Within ${round.allowed} moves: ${l.made} made.`
        : ` The fastest way takes ${round.best}: ${l.made} made.`;
      sub = `${count}${this.goalText()}${moves}`;
    }
    this.ctx.setStatus(e.name, sub, tone);

    const says = (...parts) => `<div class="ol-says" aria-live="polite">${parts.filter(Boolean).join('')}</div>`;
    const method = `<details class="eg-method" ${l.stage === 'practice' && matchMedia('(max-width: 700px)').matches ? '' : 'open'}><summary>The method</summary><ol>${e.method.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>`;
    let body;
    if (l.stage === 'watch') {
      const { moves } = l.demo;
      const end = l.ply >= moves.length;
      const black = l.demo.fen.split(' ')[1] === 'b';
      let list = '';
      moves.forEach((m, i) => {
        const n = i + (black ? 1 : 0);
        if (n % 2 === 0 || i === 0) list += `<span class="ol-pair"><span class="num">${Math.floor(n / 2) + 1}${n % 2 ? '…' : '.'}</span>`;
        list += `<span class="ol-mv ${i === l.ply - 1 ? 'current' : ''} ${i >= l.ply ? 'ahead' : ''}">${m.san}</span>`;
        if (n % 2 || i === moves.length - 1) list += '</span>';
      });
      body = `<div class="ol-moves" aria-label="Moves">${list}</div>
        ${says(`<p>${l.said || esc(e.idea)}</p>`)}
        <div class="actions three">
          <button class="btn" data-do="prev" aria-label="Back one move" ${l.ply ? '' : 'disabled'}>◀</button>
          <button class="btn" data-do="pause">${l.playing ? 'Pause' : end ? 'Watch again' : 'Play'}</button>
          <button class="btn" data-do="next" aria-label="Forward one move" ${end ? 'disabled' : ''}>▶</button>
        </div>
        <button class="btn wide ${l.done ? 'primary' : ''}" data-do="stage" data-id="practice">${l.done ? 'Now you try' : 'Skip to practice'}</button>
        ${l.done ? method : ''}`;
    } else if (l.loading) {
      body = says('<p>Working out the best move for every position. This takes a few seconds the first time.</p>');
    } else if (l.result) {
      const { ok, text, last } = l.result;
      const next = this.nextLesson();
      let buttons;
      if (!last) buttons = '<button class="btn primary wide" data-do="round">Next position</button>';
      else if (l.stage === 'practice') {
        buttons = `<div class="actions"><button class="btn" data-do="round">Another position</button>
          <button class="btn primary" data-do="stage" data-id="test">Take the test</button></div>`;
      } else if (ok) {
        buttons = `<div class="actions"><button class="btn" data-do="stage" data-id="test">Again</button>
          ${next ? `<button class="btn primary" data-do="lesson" data-id="${next.id}">Next endgame</button>` : '<button class="btn primary" data-do="leave">Done</button>'}</div>
          ${next ? `<p class="note">Next: ${esc(next.name)}</p>` : ''}`;
      } else {
        buttons = `<div class="actions"><button class="btn" data-do="stage" data-id="practice">Back to practice</button>
          <button class="btn primary" data-do="stage" data-id="test">Try the test again</button></div>`;
      }
      body = `${says(l.warn && `<p class="ol-warn">${l.warn}</p>`, text && `<p>${esc(text)}</p>`)}${buttons}`;
    } else {
      const mine = l.info?.turn === l.round.you;
      const buttons = l.stuck ? '<button class="btn primary wide" data-do="back">Take it back</button>'
        : l.stage === 'practice' ? `<div class="actions"><button class="btn" data-do="hint" ${mine && !l.hinted ? '' : 'disabled'}>Hint</button>
            <button class="btn" data-do="round">New position</button></div>`
        : '<button class="btn wide" data-do="stage" data-id="practice">Back to practice</button>';
      body = `${says(l.warn && `<p class="ol-warn">${l.warn}</p>`, l.said && `<p>${esc(l.said)}</p>`, l.ask && !l.warn && `<p class="ol-ask">${esc(l.ask)}</p>`,
        !l.warn && !l.said && !l.ask && `<p class="eg-quiet">${mine ? 'Your move.' : '…'}</p>`)}
        ${buttons}
        ${l.stage === 'practice' ? method : '<p class="note">No hints in the test. One move that gives the result away, and it’s over.</p>'}`;
    }

    $('endgame-panel').innerHTML = `
      <div class="card">
        <div class="ol-stages" role="group" aria-label="Steps">${STAGES.map(([id, name], i) =>
          `<button class="${i === at ? 'active' : ''} ${st > i ? 'done' : ''}" data-do="stage" data-id="${id}" aria-pressed="${i === at}"><i>${st > i ? '✓' : i + 1}</i>${name}</button>`).join('')}</div>
        ${body}
      </div>
      <button class="btn wide" data-do="leave">‹ All endgames</button>`;
  }

  // ---------- Buttons ----------

  bind() {
    $('endgames-panel').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-do]');
      if (!btn) return;
      if (btn.dataset.do === 'lesson') this.start(btn.dataset.id);
      else if (btn.dataset.do === 'review') this.start(this.due()[0], 'test');
    });
    $('endgame-panel').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-do]');
      const { l } = this;
      if (!btn || !l) return;
      const { id } = btn.dataset;
      switch (btn.dataset.do) {
        case 'prev': this.stepWatch(-1); break;
        case 'next': this.stepWatch(1); break;
        case 'pause':
          if (l.playing) { l.run++; l.playing = false; this.render(); }
          else if (l.ply >= l.demo.moves.length) this.setStage('watch');
          else this.watch();
          break;
        case 'stage': this.setStage(id); break;
        case 'round': this.newRound(); break;
        case 'hint': this.hint(); break;
        case 'back': this.takeBack(); break;
        case 'lesson': this.begin(id); break;
        case 'leave': this.ctx.openPage(); break;
      }
    });
  }

  /** Starts a lesson from the page, or from anywhere else in the app. */
  start(id, stage = null) {
    if (!id || !endgameById(id)) return;
    this.l = null;
    this.ctx.openLesson();  // first, because changing screens clears the board's arrows
    this.begin(id, stage);
  }
}
