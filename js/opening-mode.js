// The Openings part of the app: a page to choose what to learn, a page for each
// opening, and the lesson for one line on the board.
//
// A line is learned in three steps: watch it with the reasons, copy it with
// arrows, then play it from memory. A line played from memory without a mistake
// is "known", and comes back after 1, 3, 7 and 21 days (see lineRecalled in js/learn.js).
// The lessons themselves are in js/opening-lessons.js.

import { Chess } from './vendor/chess.js';
import { OPENINGS, PRINCIPLES } from './opening-lessons.js';
import { BANDS, SLOTS, bandOf, findLine, leftLine, linesFor, openingById, otherLineWith, ownMoves, readLine } from './study.js';
import { colorName, drawGame, drawPosition, lastMove, tryMove, wait } from './chess-util.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const STAGES = [['watch', 'Watch'], ['copy', 'Copy'], ['memory', 'From memory']];
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const arrow = (m) => ({ from: m.from, to: m.to, color: 'blue' });
/** "3. Bc4" or "3... Bc5" */
const numbered = (m, ply) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'} ${m.san}`;
/** Long enough to read a reason. */
const readTime = (text) => Math.max(1800, 900 + text.length * 55);

/** Openings whose lessons still exist, from a saved list of ids. */
const real = (ids) => (ids || []).filter((id) => openingById(id));

/** How well an opening is known, for My sky and the lists: { known, total, due }. */
export function openingProgress(o, learn, band, now = Date.now()) {
  const lines = o.lines.filter((l) => l.band <= band || learn.line(l.id).st === 3);
  const known = lines.filter((l) => learn.line(l.id).st === 3);
  return { known: known.length, total: lines.length, due: known.filter((l) => learn.line(l.id).due <= now).length };
}

/** Known lines that are due, and whose lessons still exist. */
export const dueLines = (learn, now = Date.now()) => learn.linesDue(now).filter((id) => findLine(id));

/**
 * A note for after a game: where it left a line the player is learning, as HTML, or ''.
 * moves: the game's moves (UCI), color: the player's side.
 */
export function leftLineHtml(moves, color, learn) {
  const found = leftLine(moves, color, real(learn.openings.mine));
  if (!found) return '';
  const { opening: o, line, ply, move } = found;
  const title = `<h3>Your opening</h3><b class="lesson-title">${esc(o.name)}</b>`;
  if (found.stayed) return `${title}<p class="lead">You followed “${esc(line.name)}” all the way. From there you were on your own, and that is the plan.</p>`;
  if (found.theirs) return `${title}<p class="lead">You stayed in your lines until move ${Math.floor(ply / 2) + 1}, when they played something the lines don’t cover. When that happens, fall back on the idea. ${esc(o.idea.split('. ')[0])}.</p>`;
  const chess = new Chess(move.fen);
  const played = tryMove(chess, { from: found.played.slice(0, 2), to: found.played.slice(2, 4), promotion: found.played[4] });
  return `${title}<p class="lead">You left “${esc(line.name)}” on move ${Math.floor(ply / 2) + 1}: you played <b>${esc(played?.san || found.played)}</b>, and the line plays <b>${esc(move.san)}</b>. ${esc(move.note)}</p>
    <button class="btn wide" data-line="${esc(line.id)}">Practice that line</button>`;
}

export class OpeningMode {
  /**
   * ctx also has: gameRating() -> { rating, here: kind of in-app rating used, or null }, openLine(), openPage(),
   * restBoard(), explore({ title, moves, me }) opens the board that shows what masters play, playOpening(opening) -> false if a coach game is already going.
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.view = null;  // the opening whose page is open, or null for the list
    this.l = null;     // the line being learned
    this.bind();
  }

  get learn() { return this.ctx.learn; }
  get band() { return bandOf(this.ctx.gameRating().rating); }
  get mine() { return real(this.learn.openings.mine); }

  // ---------- What to do next ----------

  /**
   * The one thing to suggest now:
   *   { kind: 'due', count } lines to play again, { kind: 'line', o, line } the next line of an opening
   *   being learned, { kind: 'opening', o, fresh } an opening to start, or null when all is done for now.
   */
  nextUp() {
    const { learn, band, mine } = this;
    const due = dueLines(learn);
    if (due.length) return { kind: 'due', count: due.length };
    const bySlot = (id) => SLOTS.findIndex((s) => s.id === openingById(id).slot);
    for (const id of [...mine].sort((a, b) => bySlot(a) - bySlot(b))) {
      const o = openingById(id);
      const line = linesFor(o, band).find((l) => learn.line(l.id).st < 3);
      if (line) return { kind: 'line', o, line };
    }
    const open = OPENINGS.filter((o) => o.band <= band && !mine.includes(o.id));
    // A job nothing covers yet comes first (White, then each answer as Black), then what the rating has added.
    for (const slot of SLOTS) {
      if (mine.some((id) => openingById(id).slot === slot.id)) continue;
      const o = open.filter((x) => x.slot === slot.id).sort((a, b) => a.band - b.band)[0];
      if (o) return { kind: 'opening', o, fresh: false };
    }
    const o = open.sort((a, b) => a.band - b.band)[0];
    return o ? { kind: 'opening', o, fresh: true } : null;
  }

  /** One line about what's next, for the cards on Today and Practice. */
  nextNote() {
    const next = this.nextUp();
    if (!next) return 'All lines known for now. They come back when they’re due.';
    if (next.kind === 'due') return `${many(next.count, 'line')} to play from memory`;
    if (next.kind === 'line') return `Next: ${next.o.name}, ${next.line.name.replace(/^[A-Z](?![a-z]*:)/, (c) => c.toLowerCase())}`;
    return next.fresh ? `New at your rating: ${next.o.name}` : `Start with the ${next.o.name}`;
  }

  /** The openings being learned, for My sky: [{ id, name, level: 0 to 5, text, due }]. */
  forSky() {
    return this.mine.map((id) => {
      const o = openingById(id);
      const { known, total, due } = openingProgress(o, this.learn, this.band);
      return { id, name: o.name, level: known ? Math.max(1, Math.floor((known / total) * 5)) : 0, text: `${known} of ${many(total, 'line')}`, due };
    });
  }

  // ---------- The pages ----------

  enterPage() {
    $('openings-panel').hidden = false;
    if (this.view && !openingById(this.view)) this.view = null;
    this.renderPage();
  }

  leavePage() {
    $('openings-panel').hidden = true;
  }

  /** Opens an opening's page (or the list, with null). */
  show(id) {
    this.view = openingById(id) ? id : null;
  }

  renderPage() {
    const o = this.view && openingById(this.view);
    $('openings-panel').innerHTML = o ? this.openingHtml(o) : this.homeHtml();
    document.querySelector('.panel').scrollTop = 0;
    if (!o) {
      this.ctx.setStatus('Openings', 'Learn a few openings well: the ideas first, then the moves.', '');
      return this.ctx.restBoard();
    }
    this.ctx.setStatus(o.name, `${SLOTS.find((s) => s.id === o.slot).name}.`, '');
    // The board shows where the main line ends up.
    const { board } = this.ctx;
    const chess = new Chess();
    for (const m of readLine(o, o.lines[0])) chess.move(m.san);
    board.setOrientation(o.side);
    board.setInteractive(false);
    drawPosition(board, chess, null, { wrong: [], right: [] });
  }

  statusOf(o) {
    const { learn, band } = this;
    if (this.mine.includes(o.id)) {
      const { known, total, due } = openingProgress(o, learn, band);
      return `Learning: ${known} of ${many(total, 'line')} known${due ? `, ${due} due` : ''}`;
    }
    return o.band > band ? `Suggested from ${BANDS[o.band].from}` : 'Suggested at your rating';
  }

  homeHtml() {
    const { band, mine } = this;
    const { rating, here } = this.ctx.gameRating();
    const typed = this.learn.openings.rating;
    const next = this.nextUp();
    const nextCard = !next ? '<div class="card result"><b>All caught up</b><span>Every line you are learning is known for now. They come back when they’re due.</span></div>'
      : next.kind === 'due' ? `<div class="card today-game ol-next"><span><b>${many(next.count, 'line')} to play from memory</b><small>They come back so they stick.</small></span><button class="btn primary" data-do="review">Start</button></div>`
      : next.kind === 'line' ? `<div class="card today-game ol-next"><span><b>Next: ${esc(next.line.name)}</b><small>${esc(next.o.name)}</small></span><button class="btn primary" data-do="line" data-id="${next.line.id}">Go</button></div>`
      : `<div class="card today-game ol-next"><span><b>${next.fresh ? 'New at your rating' : 'Start here'}: ${esc(next.o.name)}</b><small>${esc(SLOTS.find((s) => s.id === next.o.slot).name)}</small></span><button class="btn primary" data-do="open" data-id="${next.o.id}">Open</button></div>`;
    const row = (o) => {
      const on = mine.includes(o.id);
      const fresh = !on && band > 0 && o.band === band;
      return `<button class="skill-row ${o.band > band && !on ? 'ol-later' : ''}" data-do="open" data-id="${o.id}">
        <span><b>${esc(o.name)}</b><small>${esc(this.statusOf(o))}</small></span>
        ${on ? '<span class="ol-tag on">Mine</span>' : fresh ? '<span class="ol-tag new">New</span>' : ''}</button>`;
    };
    const order = (o) => (mine.includes(o.id) ? -1 : o.band);
    return `
      ${nextCard}
      <div class="card">
        <label class="row ol-rating"><span>Your game rating</span>
          <input class="field" id="ol-rating" type="number" inputmode="numeric" min="100" max="3000" step="10" value="${typed ?? ''}" placeholder="${rating ?? '?'}" aria-describedby="ol-rating-note"></label>
        <p class="note" id="ol-rating-note">${typed ? '' : here ? `Using your ${here} rating here (${rating}). Type another to change it. ` : 'Your rapid or blitz rating, from any chess site. Not your puzzle rating. '}<b>${BANDS[band].name}:</b> ${BANDS[band].focus}</p>
      </div>
      ${SLOTS.map((slot) => `<div class="card"><h3>${slot.name}</h3>
        ${OPENINGS.filter((o) => o.slot === slot.id).sort((a, b) => order(a) - order(b)).map(row).join('')}</div>`).join('')}
      <div class="card today-game"><span><b>Opening explorer</b><small>See what masters play, and how often each move wins</small></span><button class="btn" data-do="explore">Open</button></div>
      <p class="note">You need three: one opening as White, and an answer as Black to each of White’s two main first moves. Suggestions are added as your rating goes up, and nothing you have learned is taken away.</p>
      <details class="card ol-principles"><summary>The four opening principles</summary>
        ${PRINCIPLES.map(([name, text]) => `<p><b>${name}.</b> ${text}</p>`).join('')}
        <p class="note">Following these wins more games under 1000 than any memorized line. Every move in the lessons comes back to one of them.</p></details>`;
  }

  lineStatus(o, line) {
    const l = this.learn.line(line.id);
    if (l.st === 3) return l.due <= Date.now() ? 'Ready to play from memory again' : `Known. Comes back ${this.learn.lineComesBack(line.id)}`;
    if (l.st === 2) return 'Copied. Next: from memory';
    if (l.st === 1) return 'Watched. Next: copy it';
    return `${many(ownMoves(o, line), 'move')} to learn`;
  }

  openingHtml(o) {
    const { band } = this;
    const on = this.mine.includes(o.id);
    const row = (line) => {
      const { st } = this.learn.line(line.id);
      return `<button class="skill-row" data-do="line" data-id="${line.id}">
        <span><b>${line.kind === 'trap' ? '<span class="ol-tag trap">Trap</span> ' : ''}${esc(line.name.replace(/^Trap: /, '').replace(/^[a-z]/, (c) => c.toUpperCase()))}</b><small>${esc(this.lineStatus(o, line))}</small></span>
        <span class="ol-dots" role="img" aria-label="${st} of 3 steps done">${[1, 2, 3].map((n) => `<i class="${st >= n ? 'on' : ''}"></i>`).join('')}</span></button>`;
    };
    const now = o.lines.filter((l) => l.band <= band);
    const later = o.lines.filter((l) => l.band > band);
    const laterFrom = later.length ? BANDS[Math.min(...later.map((l) => l.band))].from : 0;
    return `
      <button class="btn wide" data-do="home">‹ All openings</button>
      <div class="card">
        <p class="lead">${esc(o.idea)}</p>
        <p class="note">${o.band > band ? `Suggested from ${BANDS[o.band].from}, but you can start whenever you like.` : `Suggested for ${BANDS[o.band].name.toLowerCase()}${o.band < BANDS.length - 1 ? ' and up' : ''}.`}</p>
        ${on ? '<p class="note ol-mine"><span><span class="ol-tag on">Mine</span> In your openings.</span><button class="link" data-do="drop">Remove</button></p>'
          : '<button class="btn primary wide" data-do="add">Learn this opening</button>'}
      </div>
      <div class="card"><h3>${later.length && !now.length ? 'Lines' : 'Lines to learn'}</h3>
        ${now.map(row).join('')}
        ${later.length ? `${now.length ? `<h3>For later, from ${laterFrom}</h3>` : ''}${later.map(row).join('')}` : ''}
        <p class="note">Each line: watch it, copy it, then play it from memory. Known lines come back after 1, 3, 7 and 21 days.</p>
      </div>
      <div class="card"><h3>Try it in a game</h3>
        <p class="note">The coach plays into this opening, choosing among the replies in these lines, then plays on by itself. You play ${colorName(o.side)}. The game doesn’t count for a rating.</p>
        <button class="btn wide" data-do="play">Play it against the coach</button>
        <p class="note" id="ol-play-note" role="status"></p>
      </div>
      <div class="card today-game"><span><b>What masters play</b><small>How often each move is played here, and who wins</small></span><button class="btn" data-do="explore">Open</button></div>`;
  }

  // ---------- A line on the board ----------

  /**
   * Gets a line ready. stage: 'watch', 'copy' or 'memory'; left out, it carries on where the line was left.
   * session: it is a step of a practice session. Returns false if there's no such line.
   */
  begin(id, { stage = null, session = false } = {}) {
    const found = findLine(id);
    if (!found) return false;
    const { opening: o, line } = found;
    const { st } = this.learn.line(id);
    if (!this.mine.includes(o.id)) this.learn.setOpenings({ mine: [...this.mine, o.id] });
    this.view = o.id;
    this.l = { o, line, moves: readLine(o, line), session, run: 0 };
    this.setStage(stage || (st === 0 ? 'watch' : st === 1 ? 'copy' : 'memory'));
    return true;
  }

  enterLine() {
    $('line-panel').hidden = false;
    if (this.l) this.render();
  }

  leaveLine() {
    if (this.l) this.l.run++;
    $('line-panel').hidden = true;
    const { board } = this.ctx;
    board.setAutoShapes([]);
    board.setInteractive(false);
    board.setMarks({ wrong: [], right: [], hint: [] });
  }

  setStage(stage) {
    const { l } = this;
    const { board } = this.ctx;
    l.run++;
    Object.assign(l, {
      stage, ply: 0, chess: new Chess(), done: false, result: null,
      slips: 0,      // moves that weren't known, in "from memory"
      tries: 0,      // wrong tries at the move being asked
      shown: false,  // the arrow is showing
      playing: stage === 'watch',
      before: '',    // what was just played and why
      ask: '',       // what is being asked
      warn: '',      // what was wrong with a try
    });
    board.setOrientation(l.o.side);
    board.clearUserShapes();
    board.setAutoShapes([]);
    board.setInteractive(false);
    drawGame(board, l.chess, null, { wrong: [], right: [] });
    if (stage === 'watch') this.watch();
    else this.turn();
  }

  /** What to say about a move that has been played. */
  told(m, ply) {
    const who = m.mine ? 'You' : colorName(m.color);
    const move = `<b>${numbered(m, ply)}</b>`;
    if (this.l.stage === 'watch') return m.note ? `${move} ${esc(m.note)}` : `${move} ${colorName(m.color)}’s move.`;
    return m.mine ? `${move} ${esc(m.note)}` : `${who} played <b>${m.san}</b>.${m.note ? ` ${esc(m.note)}` : ''}`;
  }

  /** Plays the next move of the line on the board. */
  forward() {
    const { l } = this;
    const m = l.moves[l.ply];
    const played = l.chess.move(m.san);
    this.ctx.playSound(played);
    l.before = this.told(m, l.ply);
    l.ply += 1;
    l.warn = '';
    drawGame(this.ctx.board, l.chess, played, { wrong: [], right: [] });
  }

  back() {
    const { l } = this;
    if (!l.ply) return;
    l.chess.undo();
    l.ply -= 1;
    l.before = l.ply ? this.told(l.moves[l.ply - 1], l.ply - 1) : '';
    drawGame(this.ctx.board, l.chess, lastMove(l.chess), { wrong: [], right: [] });
  }

  // ----- Watch -----

  async watch() {
    const { l } = this;
    const { board } = this.ctx;
    const run = ++l.run;
    const on = () => this.l === l && l.run === run;
    l.playing = true;
    this.render();
    await wait(l.ply ? 300 : 900);
    while (on() && l.ply < l.moves.length) {
      board.setAutoShapes([arrow(l.moves[l.ply])]);
      await wait(700);
      if (!on()) return;
      board.setAutoShapes([]);
      this.forward();
      this.render();
      await wait(readTime(l.moves[l.ply - 1].note) + board.showLeft());
    }
    if (on()) this.watched();
  }

  watched() {
    const { l } = this;
    l.playing = false;
    l.done = true;
    this.learn.lineSeen(l.line.id, 1);
    this.render();
  }

  /** A button under the moves while watching: stops the playback and steps by hand. */
  stepWatch(d) {
    const { l } = this;
    l.run++;
    l.playing = false;
    this.ctx.board.setAutoShapes([]);
    if (d > 0 && l.ply < l.moves.length) this.forward();
    else if (d < 0) { this.back(); l.done = false; }
    if (l.ply >= l.moves.length) return this.watched();
    this.render();
  }

  // ----- Copy, and from memory -----

  /** Gets the next move going: the other side's is played, the learner's is asked for. */
  turn() {
    const { l } = this;
    const { board } = this.ctx;
    if (l.ply >= l.moves.length) return this.finish();
    const m = l.moves[l.ply];
    if (!m.mine) {
      const run = l.run;
      board.setInteractive(false);
      board.setAutoShapes([]);
      this.render();
      wait((l.ply ? (l.stage === 'memory' ? 1100 : 800) : 600) + board.showLeft()).then(() => {
        if (this.l !== l || l.run !== run) return;
        const mine = l.ply ? this.told(l.moves[l.ply - 1], l.ply - 1) : '';
        this.forward();
        // In "from memory" the reason for the move just found stays up beside their reply.
        if (l.stage === 'memory' && mine) l.before = `${mine}<br>${l.before}`;
        this.turn();
      });
      return;
    }
    l.tries = 0;
    l.shown = l.stage === 'copy';
    l.ask = l.stage === 'copy' ? `Your move: <b>${m.san}</b>. ${esc(m.note)}` : 'Your move. What does this line play?';
    board.setAutoShapes(l.shown ? [arrow(m)] : []);
    board.setInteractive(true);
    this.render();
  }

  destsFor(sq) {
    const { l } = this;
    if (!l || l.done || l.stage === 'watch' || !l.moves[l.ply]?.mine) return [];
    return l.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  onMove(from, to) {
    const { l } = this;
    const { board } = this.ctx;
    const m = l?.moves[l.ply];
    if (!m?.mine || l.done || l.stage === 'watch') return;
    if (m.from === from && m.to === to) {
      l.ask = '';
      this.forward();
      return this.turn();
    }
    // Not the line's move: the piece goes back.
    const tried = tryMove(new Chess(l.chess.fen()), { from, to, promotion: 'q' });
    drawGame(board, l.chess, lastMove(l.chess), { wrong: [to], right: [] });
    const other = tried && l.stage === 'memory' && otherLineWith(l.o, l.line, l.chess.fen(), from + to);
    if (l.stage === 'copy') {
      l.warn = `Follow the arrow: the move is <b>${m.san}</b>.`;
    } else if (other) {
      l.warn = `<b>${tried.san}</b> is what you play in “${esc(other.name)}”. This line goes another way here.`;
    } else {
      this.ctx.playEvent('wrong');
      this.slip();
      l.warn = l.tries >= 2 ? `The move is <b>${m.san}</b>. ${esc(m.note)}`
        : `${tried ? `<b>${tried.san}</b> isn’t` : 'That isn’t'} the move here. Think about this: ${esc(m.note)}`;
      if (l.tries >= 2) this.point();
    }
    this.render();
  }

  /** Counts the move being asked as not known, once. */
  slip() {
    const { l } = this;
    if (!l.tries && !l.shown) l.slips += 1;
    l.tries += 1;
  }

  point() {
    const { l } = this;
    l.shown = true;
    this.ctx.board.setAutoShapes([arrow(l.moves[l.ply])]);
  }

  /** "Show me": the arrow and the reason, and the move counts as not known. */
  reveal() {
    const { l } = this;
    const m = l.moves[l.ply];
    if (!m?.mine || l.done) return;
    this.slip();
    this.point();
    l.warn = `The move is <b>${m.san}</b>. ${esc(m.note)}`;
    this.render();
  }

  finish() {
    const { l } = this;
    const { learn } = this;
    const id = l.line.id;
    this.ctx.board.setInteractive(false);
    this.ctx.board.setAutoShapes([]);
    l.done = true;
    l.ask = '';
    if (l.stage === 'copy') {
      learn.lineSeen(id, 2);
    } else {
      const was = learn.line(id).st;
      const clean = !l.slips;
      learn.lineRecalled(id, clean);
      l.result = clean ? { ok: true, text: `No mistakes. It comes back ${learn.lineComesBack(id)}, to make sure it has stuck.` }
        : { ok: false, text: `${many(l.slips, 'move')} to fix. ${was === 3 ? 'It comes back tomorrow.' : 'Play it once more without a mistake and it counts as known.'}` };
      this.ctx.playEvent(clean ? 'solved' : 'draw', 300);
      if (l.session) this.ctx.stepDone('line', clean);
    }
    this.render();
  }

  /** The next line of this opening that isn't known yet, or null. */
  nextLine() {
    const { l, learn } = this;
    const lines = linesFor(l.o, this.band);
    const at = lines.indexOf(l.line);
    return [...lines.slice(at + 1), ...lines.slice(0, Math.max(0, at))].find((x) => learn.line(x.id).st < 3) || null;
  }

  render() {
    const { l } = this;
    if (!l || $('line-panel').hidden) return;
    const { st } = this.learn.line(l.line.id);
    const at = STAGES.findIndex(([id]) => id === l.stage);
    const end = l.ply >= l.moves.length;

    let sub, tone = 'turn';
    if (l.stage === 'watch') sub = l.done ? 'That’s the line. Now play it yourself.' : 'Watch the moves and read why each one is played.';
    else if (l.stage === 'copy') sub = l.done ? 'That’s the whole line. Now try it with no arrows.' : 'Play the moves the arrows show.';
    else if (l.result) { sub = l.result.text; tone = l.result.ok ? 'good' : 'bad'; } else sub = 'Play the line with no help.';
    this.ctx.setStatus(l.line.name.replace(/^Trap: /, '').replace(/^[a-z]/, (c) => c.toUpperCase()), `${l.o.name}. ${sub}`, tone);

    // The moves so far. From memory, the ones still to come stay hidden.
    const hide = l.stage === 'memory' && !l.done;
    let list = '';
    l.moves.forEach((m, i) => {
      if (i % 2 === 0) list += `<span class="ol-pair"><span class="num">${i / 2 + 1}.</span>`;
      list += `<span class="ol-mv ${i === l.ply - 1 ? 'current' : ''} ${i >= l.ply ? 'ahead' : ''} ${m.mine ? 'mine' : ''}">${hide && i >= l.ply ? '?' : m.san}</span>`;
      if (i % 2 || i === l.moves.length - 1) list += '</span>';
    });

    let buttons;
    if (l.stage === 'watch') {
      buttons = `<div class="actions three">
          <button class="btn" data-do="prev" aria-label="Back one move" ${l.ply ? '' : 'disabled'}>◀</button>
          <button class="btn" data-do="pause">${l.playing ? 'Pause' : end ? 'Watch again' : 'Play'}</button>
          <button class="btn" data-do="next" aria-label="Forward one move" ${end ? 'disabled' : ''}>▶</button>
        </div>
        <button class="btn wide ${l.done ? 'primary' : ''}" data-do="stage" data-id="copy">${l.done ? 'Now you play it' : 'Skip to playing it'}</button>`;
    } else if (l.stage === 'copy') {
      buttons = l.done ? `<div class="actions"><button class="btn" data-do="stage" data-id="copy">Copy it again</button>
          <button class="btn primary" data-do="stage" data-id="memory">Now from memory</button></div>`
        : '<button class="btn wide" data-do="stage" data-id="watch">Watch it again</button>';
    } else if (!l.done) {
      buttons = `<div class="actions"><button class="btn" data-do="reveal" ${l.moves[l.ply]?.mine && !l.shown ? '' : 'disabled'}>Show me</button>
        <button class="btn" data-do="stage" data-id="copy">Back to copying</button></div>`;
    } else if (l.session) {
      buttons = '<button class="btn primary wide" data-do="session-next">Next</button>';
    } else {
      const next = this.nextLine();
      const ok = l.result.ok;
      buttons = `<div class="actions"><button class="btn ${ok ? '' : 'primary'}" data-do="stage" data-id="memory">Again</button>
        ${next ? `<button class="btn ${ok ? 'primary' : ''}" data-do="line" data-id="${next.id}">Next line</button>` : `<button class="btn ${ok ? 'primary' : ''}" data-do="done">Done</button>`}</div>
        ${next ? `<p class="note">Next: ${esc(next.name)}</p>` : ''}`;
    }

    $('line-panel').innerHTML = `
      <div class="card">
        <div class="ol-stages" role="group" aria-label="Steps">${STAGES.map(([id, name], i) =>
          `<button class="${i === at ? 'active' : ''} ${st > i ? 'done' : ''}" data-do="stage" data-id="${id}" ${l.session ? 'disabled' : ''} aria-pressed="${i === at}"><i>${st > i ? '✓' : i + 1}</i>${name}</button>`).join('')}</div>
        <div class="ol-moves" aria-label="Moves">${list}</div>
        <div class="ol-says" aria-live="polite">
          ${l.before ? `<p>${l.before}</p>` : l.stage === 'watch' ? `<p>${esc(l.o.idea)}</p>` : ''}
          ${l.warn ? `<p class="ol-warn">${l.warn}</p>` : ''}
          ${l.ask && !l.warn ? `<p class="ol-ask">${l.ask}</p>` : ''}
        </div>
        ${buttons}
      </div>
      ${l.session ? (l.done ? '' : '<button class="btn wide" data-do="session-next">Skip</button>')
        : `<button class="btn wide" data-do="leave">‹ ${esc(l.o.name)}</button>`}`;
  }

  // ---------- Buttons ----------

  bind() {
    $('openings-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-do]');
      if (!btn) return;
      const { id } = btn.dataset;
      const o = this.view && openingById(this.view);
      switch (btn.dataset.do) {
        case 'home': this.view = null; this.renderPage(); break;
        case 'open': this.view = id; this.renderPage(); break;
        case 'add': this.learn.setOpenings({ mine: [...this.mine, o.id] }); this.renderPage(); break;
        case 'drop': this.learn.setOpenings({ mine: this.mine.filter((x) => x !== o.id) }); this.renderPage(); break;
        case 'line': this.start(id); break;
        case 'explore': this.ctx.explore(o ? { title: o.name, me: o.side, moves: readLine(o, o.lines[0]).map((m) => m.uci) } : {}); break;
        case 'review': this.start(dueLines(this.learn)[0], 'memory'); break;
        case 'play':
          if (!this.ctx.playOpening(o)) $('ol-play-note').textContent = 'You have a game with the coach going. Finish it first, or resign it.';
          break;
      }
    });
    $('openings-panel').addEventListener('change', (e) => {
      if (e.target.id !== 'ol-rating') return;
      const n = Math.round(Number(e.target.value));
      this.learn.setOpenings({ rating: n > 0 ? Math.max(100, Math.min(3000, n)) : null });
      this.renderPage();
    });
    $('line-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-do]');
      const { l } = this;
      if (!btn || !l) return;
      const { id } = btn.dataset;
      switch (btn.dataset.do) {
        case 'prev': this.stepWatch(-1); break;
        case 'next': this.stepWatch(1); break;
        case 'pause':
          if (l.playing) { l.run++; l.playing = false; this.ctx.board.setAutoShapes([]); this.render(); }
          else if (l.ply >= l.moves.length) this.setStage('watch');
          else this.watch();
          break;
        case 'stage': this.setStage(id); break;
        case 'reveal': this.reveal(); break;
        case 'line': this.begin(id); break;
        case 'done': case 'leave': this.ctx.openPage(); break;
        case 'session-next': this.ctx.next(); break;
      }
    });
  }

  /** Starts a line from one of the pages. */
  start(id, stage = null) {
    if (!id || !findLine(id)) return;
    this.l = null;
    this.ctx.openLine();  // first, because changing screens clears the board's arrows
    this.begin(id, { stage });
  }
}
