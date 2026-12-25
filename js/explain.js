// The coach on the analysis board: turns a position and what the engine found
// into short steps. Each step is one sentence, the arrows that go with it, and
// maybe a move to play on the board. Everything said here is worked out from the
// rules and the engine: there is no language model behind it.
//
// A step: { text, move?, back?, arrows: [{ from, to, by, kind }], rings: [{ square, by }] }
//   move   a move (UCI) to play before the sentence
//   back   'now' or 'before': first put the board back to the question's position,
//          or to the one before the last move
//   by     the side an arrow belongs to, 'w' or 'b'. kind 'guard' is for protecting.

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { applyUci, kingInCheckSquare, pieceName } from './chess-util.js';
import { POINTS, classify, isMate, material, playLine } from './insight.js';
import { BOOK_COST } from './openings.js';
import { exchange, lineUp, net, pieces, targets, tradeValue, uncovered } from './skills.js';

const other = (c) => (c === 'w' ? 'b' : 'w');
const cap = (s) => s && s[0].toUpperCase() + s.slice(1);
const list = (words) => (words.length < 2 ? words[0] || '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const points = (n) => `${n} point${n === 1 ? '' : 's'}`;
const DECIDED = 1000;
const clamp = (s) => Math.max(-DECIDED, Math.min(DECIDED, s));
const STILL_WON = 700;
const THREAT = 150;   // centipawns a threat has to be worth
const forWhite = (score, color) => (color === 'w' ? score : -score);
const worth = (type) => (type === 'k' ? 100 : POINTS[type]);

/** How to talk about the two sides: "you" and "they", or White and Black when nobody here played the game. */
export class Talk {
  constructor(me) { this.me = me; }
  who(c) { return !this.me ? (c === 'w' ? 'White' : 'Black') : c === this.me ? 'you' : 'they'; }
  /** "you take" / "White takes" */
  does(c, plural, single) { return `${this.who(c)} ${this.me ? plural : single}`; }
  whose(c) { return !this.me ? (c === 'w' ? 'White’s' : 'Black’s') : c === this.me ? 'your' : 'their'; }
  whom(c) { return !this.me ? (c === 'w' ? 'White' : 'Black') : c === this.me ? 'you' : 'them'; }
  piece(p) { return `${this.whose(p.color)} ${pieceName(p.type)} on ${p.square}`; }
}

/** "knight to f3", "pawn takes the bishop on c5", "castle on the king’s side" */
export function moveWords(m) {
  if (m.flags.includes('k')) return 'castle on the king’s side';
  if (m.flags.includes('q')) return 'castle on the queen’s side';
  const turns = m.promotion ? `, and it becomes a ${pieceName(m.promotion)}` : '';
  return `${pieceName(m.piece)} ${m.captured ? `takes the ${pieceName(m.captured)} on ${m.to}` : `to ${m.to}`}${turns}`;
}

/** The same as a sentence: "Your knight goes to f3", "They castle on the king’s side" */
function moveSays(m, talk) {
  if (/[kq]/.test(m.flags)) return `${cap(talk.does(m.color, 'castle', 'castles'))} on the ${m.flags.includes('k') ? 'king' : 'queen'}’s side`;
  const words = moveWords(m);
  return `${cap(talk.whose(m.color))} ${m.captured ? words : words.replace(' to ', ' goes to ')}`;
}

/** Captures that were still going on when the line began, so a take-back isn't counted as a win. */
function openTrade(trail) {
  const out = [];
  for (const m of [...trail].reverse()) {
    if (!m.captured) break;
    out.unshift(m);
  }
  return out;
}

/** The same position with the other side to move, or null while the king is in check. */
export function passed(fen) {
  if (new Chess(fen).inCheck()) return null;
  const f = fen.split(' ');
  f[1] = other(f[1]);
  f[3] = '-';
  return f.join(' ');
}

/** The position as `color` would see it on their move, even if a king is in check. */
function asMover(chess, color) {
  if (chess.turn() === color) return new Chess(chess.fen());
  const f = chess.fen().split(' ');
  f[1] = color;
  f[3] = '-';
  return new Chess(f.join(' '));
}

/** Pieces of `color` the other side can win something by taking: [{ piece, by, gain }], biggest first. */
export function inDanger(chess, color) {
  const c = asMover(chess, other(color));
  const out = [];
  for (const piece of pieces(chess, color)) {
    if (piece.type === 'k') continue;
    const gain = exchange(c, piece.square);
    if (gain <= 0) continue;
    const taker = c.moves({ verbose: true }).filter((m) => m.to === piece.square && m.captured).sort((a, b) => worth(a.piece) - worth(b.piece))[0];
    out.push({ piece, gain, by: { square: taker.from, type: taker.piece, color: other(color) }, free: !chess.attackers(piece.square, color).length });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

const arrow = (from, to, by, kind = 'attack') => ({ from, to, by, kind });

/**
 * What a move does, most important first: [{ text, arrows }].
 * `chess` is the position before it; `m` is one of its moves; `prev` is the move before that, if known.
 */
export function pointsOf(chess, m, talk, prev = null) {
  const me = m.color, them = other(me);
  const after = new Chess(chess.fen());
  after.move(m.san);
  const type = m.promotion || m.piece;
  const mover = { square: m.to, type, color: me };
  const name = pieceName(type);
  const out = [];
  const add = (text, arrows = []) => out.push({ text: `${cap(text)}.`, arrows });
  const king = after.inCheck() && kingInCheckSquare(after);
  const checkers = king ? after.attackers(king, me).map((sq) => arrow(sq, king, me)) : [];

  if (after.isCheckmate()) {
    add(`That’s checkmate: the king is attacked and has nowhere safe to go`, checkers);
    return out;
  }
  if (after.isStalemate()) {
    add(`That’s stalemate: ${talk.does(them, 'have', 'has')} no legal move, so it’s a draw`);
    return out;
  }
  if (m.captured) {
    const value = tradeValue(new Chess(chess.fen()), m);
    const backers = after.moves({ verbose: true }).filter((r) => r.to === m.to && r.captured);
    if (prev?.captured && prev.to === m.to) add('that takes back');
    else if (!backers.length) add(`nothing can take back, so it wins ${points(POINTS[m.captured])}`);
    else if (value > 0) add(`even if ${talk.does(them, 'take', 'takes')} back, it wins ${points(value)}`, [arrow(backers[0].from, m.to, them)]);
    else if (value === 0) add(`${talk.who(them)} can take back, so it’s an even trade`, [arrow(backers[0].from, m.to, them)]);
    else add(`${talk.who(them)} can take back, so it gives up ${points(-value)} for now`, [arrow(backers[0].from, m.to, them)]);
  }
  if (king) add(checkers.length > 1 ? 'it’s a double check, so the king has to move' : `it gives check${checkers[0]?.from !== m.to ? ' from the piece behind it' : ''}`, checkers);

  const old = new Set(m.promotion ? [] : targets(chess, m.from).map((t) => t.square));
  const hits = targets(after, m.to).filter((t) => t.type !== 'k');
  const fresh = hits.filter((t) => !old.has(t.square));
  const safe = exchange(new Chess(after.fen()), m.to) === 0;
  if (hits.length + (king ? 1 : 0) > 1 && fresh.length && safe) {
    const all = [...(king && checkers[0].from === m.to ? [`${talk.whose(them)} king`] : []), ...hits.slice(0, 3).map((t) => talk.piece(t))];
    if (all.length > 1) add(`that’s a fork: the ${name} attacks ${list(all)} at the same time`, [...checkers, ...hits.slice(0, 3).map((t) => arrow(m.to, t.square, me))]);
  }
  if (!out.some((p) => p.text.includes('fork')) && fresh.length) {
    const t = fresh[0];
    const why = worth(t.type) > worth(type) ? `which is worth more than a ${name}` : 'which nothing protects';
    add(`the ${name} now attacks ${talk.piece(t)}, ${why}`, [arrow(m.to, t.square, me)]);
  }
  const opened = uncovered(chess, after, m);
  if (opened && opened.hit.type !== 'k') {
    add(`it opens the way for ${talk.piece(opened.by)}, which now attacks ${talk.piece(opened.hit)}`, [arrow(opened.by.square, opened.hit.square, me)]);
  }
  const pin = 'brq'.includes(type) && lineUp(after, me, 'pin', m.to);
  if (pin && pin.by.square === m.to && pin.front.type !== 'p') {
    add(`it pins ${talk.piece(pin.front)}, because ${talk.whose(them)} ${pieceName(pin.behind.type)} stands behind it`, [arrow(m.to, pin.front.square, me), arrow(pin.front.square, pin.behind.square, me, 'guard')]);
  }

  // Trouble it gets out of.
  const before = inDanger(chess, me);
  const still = new Set(inDanger(after, me).map((d) => d.piece.square));
  const saved = before.find((d) => d.piece.square === m.from);
  if (saved && !still.has(m.to) && !m.captured) add(`it gets the ${pieceName(m.piece)} away from ${talk.piece(saved.by)}`, [arrow(saved.by.square, m.from, them)]);
  const guarded = before.find((d) => d.piece.square !== m.from && !still.has(d.piece.square) && after.get(d.piece.square)?.color === me);
  if (guarded) {
    const direct = after.attackers(guarded.piece.square, me).includes(m.to);
    add(direct ? `it protects ${talk.piece(guarded.piece)}` : `it takes care of the attack on ${talk.piece(guarded.piece)}`,
      direct ? [arrow(m.to, guarded.piece.square, me, 'guard')] : after.get(guarded.by.square)?.color === them ? [arrow(guarded.by.square, guarded.piece.square, them)] : []);
  }

  // Quieter reasons.
  const home = me === 'w' ? '1' : '8';
  const number = Number(chess.fen().split(' ')[5]);
  if (/[kq]/.test(m.flags)) add('the king is safer in the corner, and the rook joins the game', []);
  else if ('nb'.includes(m.piece) && m.from[1] === home && number <= 15) add(`it brings the ${name} into the game`);
  else if (m.piece === 'p' && !m.captured && ['d4', 'e4', 'd5', 'e5'].includes(m.to) && number <= 12) add('it takes space in the center');
  if (type === 'p' && !m.captured && isPassed(after, mover)) add(`nothing can stop this pawn with a pawn of ${talk.whose(them)} own, so it’s on its way to becoming a queen`.replace('White’s own', 'White').replace('Black’s own', 'Black'));
  if ('rq'.includes(m.piece) && !m.captured && openFile(after, m.to) && !openFile(chess, m.from)) add(`it moves to an open column, where no pawns are in the way`);
  return out;
}

/** No enemy pawn in front of it, on its own column or the ones beside it. */
function isPassed(chess, pawn) {
  const f = pawn.square.charCodeAt(0), r = Number(pawn.square[1]), up = pawn.color === 'w' ? 1 : -1;
  return !pieces(chess, other(pawn.color)).some((p) => p.type === 'p' && Math.abs(p.square.charCodeAt(0) - f) < 2 && (Number(p.square[1]) - r) * up > 0);
}

const openFile = (chess, sq) => ![1, 2, 3, 4, 5, 6, 7, 8].some((r) => chess.get(sq[0] + r)?.type === 'p');

/** Goes through a line one move at a time, saying what each move does. */
export function lineSteps(fen, line, talk, { max = 5, lead = null, detail = 1, prev = null } = {}) {
  const chess = new Chess(fen);
  const steps = [];
  const { moves } = playLine(fen, line.slice(0, max));
  moves.forEach((m, i) => {
    const said = pointsOf(chess, m, talk, moves[i - 1] || prev).slice(0, i === 0 ? Math.max(detail, 1) : 1);
    const intro = i === 0 && lead ? lead(m) : `${moveSays(m, talk)}.`;
    steps.push({ move: line[i], text: `${intro}${said[0] ? ` ${said[0].text}` : ''}`, arrows: said[0]?.arrows || [], rings: [] });
    for (const p of said.slice(1)) steps.push({ text: p.text, arrows: p.arrows, rings: [] });
    chess.move(m.san);
  });
  return { steps, moves, chess };
}

/**
 * What a line comes to, as a sentence. Empty if nothing changed hands, or if the count
 * would mislead because the engine (white: its score, White's view) likes the other side.
 */
function comesTo(moves, chess, talk, white) {
  if (!moves.length || chess.isCheckmate()) return '';
  const diff = net(moves, 'w');
  if (!diff || diff * white < 0) return '';
  return `In the end ${talk.does(diff > 0 ? 'w' : 'b', 'come', 'comes')} out ${points(Math.abs(diff))} ahead.`;
}

/** Cuts a line at a calm moment: not in the middle of a trade, and not going on for nothing. */
function untilCalm(fen, line, least, most) {
  const { moves } = playLine(fen, line.slice(0, most));
  if (/#/.test(moves.at(-1)?.san || '')) return moves.length;
  let n = Math.min(least, moves.length);
  moves.forEach((m, i) => { if (i >= n && (m.captured || /[+]/.test(m.san) || m.promotion)) n = i + 1; });
  // Don't stop right before someone takes back.
  while (n < moves.length && moves[n].captured && moves[n].to === moves[n - 1].to) n++;
  return n;
}

/** White's-view score -> "White is better, by about 1.5 points" */
export function whoIsWinning(white, talk) {
  const c = white >= 0 ? 'w' : 'b';
  const are = (words) => `${cap(talk.does(c, 'are', 'is'))} ${words}`;
  const n = Math.abs(white);
  if (isMate(white)) {
    const k = Math.max(1, Math.ceil((MATE - n) / 2));
    return `${cap(talk.does(c, 'have', 'has'))} a forced checkmate in ${k}`;
  }
  const by = `by about ${(n / 100).toFixed(1)} points`;
  if (n < 40) return 'It’s about even';
  if (n < 120) return `${are('a little better')}, ${by}`;
  if (n < 300) return `${are('clearly better')}, ${by}`;
  return `${are('winning')}, ${by}`;
}

// ---------- The questions ----------

const nothing = (title, text, extra = {}) => ({ title, steps: [{ text, arrows: [], rings: [], ...extra }] });

function gameOver(chess, talk) {
  if (chess.isCheckmate()) {
    const king = kingInCheckSquare(chess), c = other(chess.turn());
    return { title: 'Checkmate', steps: [{ text: `This is checkmate, so ${talk.does(c, 'have', 'has')} won.`, arrows: chess.attackers(king, c).map((sq) => arrow(sq, king, c)), rings: [{ square: king, by: c }] }] };
  }
  return nothing('A draw', chess.isStalemate() ? `Stalemate: ${talk.does(chess.turn(), 'have', 'has')} no legal move, but the king isn’t in check. It’s a draw.` : 'Neither side can win from here, so it’s a draw.');
}

/** All of them take { fen, last: { fen, move } | null, trail, book, look(fen), talk } and resolve to { title, steps } or null.
 *  trail: the chess.js moves that led here, the last one included.
 *  book: { name } if the last move is a known opening move. */
export const QUESTIONS = {
  async best({ fen, trail, look, talk }) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return gameOver(chess, talk);
    const seen = await look(fen);
    if (!seen?.lines.length) return null;
    const [top, second] = seen.lines;
    const me = chess.turn();
    const { moves } = playLine(fen, top.line.slice(0, 1));
    const first = moves[0];
    const mateIn = top.score > MATE - 200 ? Math.ceil((MATE - top.score) / 2) : 0;
    const title = `${cap(talk.whose(me))} best move`;
    const intro = mateIn > 1 ? `There’s a forced checkmate in ${mateIn} moves. It starts with ${moveWords(first)}.`
      : `${cap(talk.whose(me))} best move is ${moveWords(first)}.`;
    const steps = [{ text: intro, arrows: [arrow(first.from, first.to, me, 'move')], rings: [] }];
    const n = mateIn ? Math.min(top.line.length, 9) : untilCalm(fen, top.line, 2, 6);
    const line = lineSteps(fen, top.line, talk, { max: n, detail: 3, lead: () => '', prev: trail.at(-1) });
    line.steps[0].text = line.steps[0].text.trim() || (seen.lines.length === 1 ? 'It’s the only legal move.' : 'It’s a quiet move. It keeps everything protected and makes the position a bit better.');
    steps.push(...line.steps);
    const end = comesTo([...openTrade(trail), ...line.moves], line.chess, talk, forWhite(top.score, me));
    if (end) steps.push({ text: end, arrows: [], rings: [] });
    if (second && !mateIn && top.score - second.score <= 25) {
      const alt = playLine(fen, second.line.slice(0, 1)).moves[0];
      steps.push({ back: 'now', text: `${cap(moveWords(alt))} is just about as good.`, arrows: [arrow(alt.from, alt.to, me, 'move')], rings: [] });
    }
    return { title, steps };
  },

  async why({ fen, last, trail, book, look, talk }) {
    if (!last) return nothing('The last move', 'No move has been played yet. Move a piece, and I’ll tell you what I think of it.');
    const before = new Chess(last.fen);
    const m = applyUci(new Chess(last.fen), last.move);
    const me = m.color, them = other(me);
    const [a, b] = await Promise.all([look(last.fen), look(fen)]);
    if (!a?.lines.length || !b) return null;
    const after = b.lines.length ? -b.lines[0].score : new Chess(fen).isCheckmate() ? MATE : 0;
    const top = a.lines[0];
    const verdict = judge(top, last.move, after, book);
    const title = `${cap(moveWords(m))}: ${verdict.label.toLowerCase()}`;
    const good = pointsOf(before, m, talk, trail.at(-2));
    if (['best', 'good', 'book'].includes(verdict.id)) {
      const steps = [{ text: `${verdict.id === 'book' ? `That’s a known opening move${book.name ? `, part of the ${book.name}` : ''}` : verdict.id === 'best' ? 'That was the best move' : 'That was a good move'}. ${good[0]?.text || 'It’s quiet, but it doesn’t give anything away.'}`, arrows: good[0]?.arrows || [], rings: [] },
        ...good.slice(1, 3).map((p) => ({ text: p.text, arrows: p.arrows, rings: [] }))];
      if (verdict.id === 'good' && top.score - after > 15) {
        const alt = playLine(last.fen, [top.move]).moves[0];
        steps.push({ back: 'before', text: `${cap(moveWords(alt))} was a tiny bit better.`, arrows: [arrow(alt.from, alt.to, me, 'move')], rings: [] });
      }
      return { title, steps };
    }
    const steps = [];
    const bad = verdict.id === 'inaccuracy' ? 'That wasn’t the best move.' : verdict.id === 'mistake' ? 'That was a mistake.' : 'That was a big mistake.';
    // What it allows.
    if (b.lines.length) {
      const reply = b.lines[0];
      const n = reply.score > MATE - 200 ? 7 : untilCalm(fen, reply.line, 1, 6);
      const line = lineSteps(fen, reply.line, talk, { max: n, detail: 2, prev: m, lead: (r) => `${bad} Now ${talk.who(them)} can play ${moveWords(r)}.` });
      steps.push(...line.steps);
      const end = comesTo([...openTrade(trail), ...line.moves], line.chess, talk, forWhite(1, them));
      if (end) steps.push({ text: end, arrows: [], rings: [] });
    } else steps.push({ text: `${bad} It ends the game in a draw.`, arrows: [], rings: [] });
    const alt = playLine(last.fen, [top.move]).moves[0];
    steps.push({ back: 'before', text: `Better was ${moveWords(alt)}.`, arrows: [arrow(alt.from, alt.to, me, 'move')], rings: [] });
    const better = lineSteps(last.fen, top.line, talk, { max: top.score > MATE - 200 ? 7 : untilCalm(last.fen, top.line, 1, 5), detail: 2, lead: () => '', prev: trail.at(-2) });
    if (better.steps[0].text.trim() || better.steps.length > 1) {
      better.steps[0].text = better.steps[0].text.trim() || 'It keeps everything protected.';
      steps.push(...better.steps);
    }
    return { title, steps };
  },

  async threat({ fen, look, talk }) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return gameOver(chess, talk);
    const me = chess.turn(), them = other(me);
    const title = `What ${talk.does(them, 'threaten', 'threatens')}`;
    if (chess.inCheck()) {
      const king = kingInCheckSquare(chess);
      return { title, steps: [{ text: `${cap(talk.whose(me))} king is in check, so ${talk.does(me, 'have', 'has')} to deal with that first.`, arrows: chess.attackers(king, them).map((sq) => arrow(sq, king, them)), rings: [{ square: king, by: them }] }] };
    }
    const turned = passed(fen);
    const [now, then] = await Promise.all([look(fen), new Chess(turned).isGameOver() ? null : look(turned)]);
    if (!now?.lines.length) return null;
    const top = then?.lines[0];
    const quiet = () => nothing(title, `Nothing serious. If ${talk.does(me, 'made', 'made')} a quiet move, ${talk.who(them)} couldn’t win anything right away.`);
    if (!top || clamp(top.score) + clamp(now.lines[0].score) < THREAT) return quiet();
    const n = top.score > MATE - 200 ? 7 : untilCalm(turned, top.line, 1, 5);
    const line = lineSteps(turned, top.line, talk, { max: n, detail: 2, lead: (m) => `If ${talk.who(me)} did nothing, ${talk.who(them)} would play ${moveWords(m)}.` });
    // The best move there may only be a way to repair something, which isn't a threat.
    if (net(line.moves, them) <= 0 && !line.chess.isCheckmate()) return quiet();
    // The first move is shown before it's played.
    const m = line.moves[0];
    const steps = [{ text: `Watch the ${pieceName(m.piece)} on ${m.from}.`, arrows: [arrow(m.from, m.to, them)], rings: [{ square: m.from, by: them }] }, ...line.steps];
    steps[1].pass = true;
    const end = comesTo(line.moves, line.chess, talk, forWhite(1, them));
    if (end) steps.push({ text: end, arrows: [], rings: [] });
    const best = playLine(fen, now.lines[0].line.slice(0, 1)).moves[0];
    steps.push({ back: 'now', text: `The best answer is ${moveWords(best)}.`, arrows: [arrow(best.from, best.to, me, 'move')], rings: [] });
    return { title, steps };
  },

  async danger({ fen, talk }) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return gameOver(chess, talk);
    const title = 'What’s in danger';
    const steps = [];
    const sides = talk.me ? [talk.me, other(talk.me)] : [chess.turn(), other(chess.turn())];
    for (const c of sides) {
      for (const d of inDanger(chess, c).slice(0, 2)) {
        const why = d.free ? 'Nothing protects it.' : `It’s protected, but the trade costs ${talk.whom(c)} ${points(d.gain)}.`;
        steps.push({ text: `${cap(talk.piece(d.piece))} can be taken by ${talk.whose(d.by.color)} ${pieceName(d.by.type)}. ${why}`, arrows: [arrow(d.by.square, d.piece.square, d.by.color)], rings: [{ square: d.piece.square, by: d.by.color }] });
      }
      const pin = lineUp(chess, other(c), 'pin');
      if (pin && pin.front.type !== 'p') steps.push({ text: `${cap(talk.piece(pin.front))} is pinned: if it moves, ${talk.whose(c)} ${pieceName(pin.behind.type)} behind it is open to ${talk.whose(other(c))} ${pieceName(pin.by.type)}.`, arrows: [arrow(pin.by.square, pin.front.square, pin.by.color), arrow(pin.front.square, pin.behind.square, pin.by.color, 'guard')], rings: [] });
    }
    return steps.length ? { title, steps } : nothing(title, 'Nothing. Every piece on both sides is safe or protected well enough.');
  },

  async winning({ fen, look, talk }) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return gameOver(chess, talk);
    const seen = await look(fen);
    if (!seen?.lines.length) return null;
    const white = (chess.turn() === 'w' ? 1 : -1) * seen.lines[0].score;
    const steps = [{ text: `${whoIsWinning(white, talk)}.`, arrows: [], rings: [] }];
    const { diff } = material(chess);
    const c = diff > 0 ? 'w' : 'b';
    steps.push({ text: diff ? `Counting the pieces, ${talk.does(c, 'are', 'is')} ${points(Math.abs(diff))} ahead.` : 'Both sides have pieces worth the same.', arrows: [], rings: [] });
    const lead = white >= 0 ? 'w' : 'b';
    if (Math.abs(white) >= 80 && !isMate(white)) {
      // Things that can be seen on the board and speak for the side that's better.
      const out = (side) => pieces(chess, side).filter((p) => 'nb'.includes(p.type) && p.square[1] !== (side === 'w' ? '1' : '8')).length;
      const move = Number(fen.split(' ')[5]);
      if (move <= 15 && out(lead) > out(other(lead))) steps.push({ text: `${cap(talk.does(lead, 'have', 'has'))} brought out ${out(lead)} knights and bishops, and ${talk.who(other(lead))} ${out(other(lead)) || 'none'}.`, arrows: [], rings: pieces(chess, lead).filter((p) => 'nb'.includes(p.type) && p.square[1] !== (lead === 'w' ? '1' : '8')).map((p) => ({ square: p.square, by: lead })) });
      const loose = inDanger(chess, other(lead))[0];
      if (loose && chess.turn() === lead) steps.push({ text: `${cap(talk.piece(loose.piece))} is in danger.`, arrows: [arrow(loose.by.square, loose.piece.square, lead)], rings: [] });
      const runner = pieces(chess, lead).filter((p) => p.type === 'p' && isPassed(chess, p)).sort((a, b) => (lead === 'w' ? b.square[1] - a.square[1] : a.square[1] - b.square[1]))[0];
      if (runner && (lead === 'w' ? runner.square[1] >= '5' : runner.square[1] <= '4')) steps.push({ text: `${cap(talk.piece(runner))} has no pawns in its way, so it could become a queen.`, arrows: [arrow(runner.square, runner.square[0] + (lead === 'w' ? '8' : '1'), lead, 'move')], rings: [] });
    }
    return { title: 'Who’s winning', steps };
  },

  async next({ fen, trail, look, talk }) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return gameOver(chess, talk);
    const seen = await look(fen);
    if (!seen?.lines.length) return null;
    const { line } = seen.lines[0];
    const out = lineSteps(fen, line, talk, { max: untilCalm(fen, line, 6, 8), prev: trail.at(-1) });
    out.steps.unshift({ text: 'If both sides play their best moves, it could go like this.', arrows: [], rings: [] });
    const end = comesTo([...openTrade(trail), ...out.moves], out.chess, talk, forWhite(seen.lines[0].score, chess.turn()));
    if (end) out.steps.push({ text: end, arrows: [], rings: [] });
    return { title: 'What happens next', steps: out.steps };
  },
};

/**
 * How good a move was, given the engine's best line there and the score after it (both for the mover).
 * book: set for a known opening move, which is fine unless it loses a lot.
 */
export function judge(top, move, after, book = null) {
  const mate = top.score > MATE - 200;
  if (top.move === move || (mate && after > MATE - 200 && after >= top.score)) return classify(0, true);
  const drop = clamp(top.score) - clamp(after);
  // Winning a little more slowly isn't a real mistake.
  if (after >= STILL_WON && drop > 40) return classify(100, false);
  return book && drop <= BOOK_COST ? { id: 'book', label: 'Book move' } : classify(drop, false);
}

/** What one piece is doing: what it attacks, protects and is attacked by. */
export function aboutPiece(fen, square, talk) {
  const chess = new Chess(fen);
  const p = chess.get(square);
  if (!p) return null;
  const piece = { ...p, square }, them = other(p.color);
  const steps = [];
  const say = (text, arrows, rings = []) => steps.push({ text: `${cap(text)}.`, arrows, rings });
  const sees = (color) => pieces(chess, color).filter((t) => t.square !== square && chess.attackers(t.square, p.color).includes(square));
  const hits = sees(them), guards = sees(p.color).filter((t) => t.type !== 'k');
  const moves = asMover(chess, p.color).moves({ square, verbose: true }).filter((m) => m.captured !== 'k');
  if (hits.length) say(`it attacks ${list(hits.map((t) => talk.piece(t)))}`, hits.map((t) => arrow(square, t.square, p.color)));
  if (guards.length) say(`it protects ${list(guards.map((t) => talk.piece(t)))}`, guards.map((t) => arrow(square, t.square, p.color, 'guard')));
  const on = chess.attackers(square, them), by = chess.attackers(square, p.color);
  const names = (squares, color) => list(squares.map((sq) => talk.piece({ ...chess.get(sq), square: sq, color })));
  if (p.type !== 'k') {
    if (on.length) {
      const danger = inDanger(chess, p.color).find((d) => d.piece.square === square);
      say(`it’s attacked by ${names(on, them)}${by.length ? `, and protected by ${names(by, p.color)}` : ', and nothing protects it'}`,
        [...on.map((sq) => arrow(sq, square, them)), ...by.map((sq) => arrow(sq, square, p.color, 'guard'))]);
      say(danger ? `if it’s taken now, that costs ${talk.whom(p.color)} ${points(danger.gain)}` : 'it’s safe for now: taking it wouldn’t win anything', []);
    } else say(by.length ? `nothing attacks it, and it’s protected by ${names(by, p.color)}` : 'nothing attacks it, but nothing protects it either', by.map((sq) => arrow(sq, square, p.color, 'guard')));
  }
  const spots = new Set(moves.map((m) => m.to)).size;
  say(spots ? `it has ${spots} square${spots === 1 ? '' : 's'} it can move to` : 'it can’t move right now', [], [{ square, by: p.color }]);
  return { title: cap(talk.piece(piece)), steps };
}
