// Turns a finished (or running) game into a plan for a highlight video: which
// moves fly by, which ones hit hard, and where the game freezes to show the
// moves that could have been played. No drawing here; see scene.js for that.
//
// Every length is counted in steps of a quarter second, half a beat of the
// soundtrack, so that pieces land on the beat.

import { Chess } from '../vendor/chess.js';
import { POINTS, isMate } from '../insight.js';
import { applyUci, positionMap, pieceName } from '../chess-util.js';

export const STEP = 0.25;
const LAND = 1;                  // every move lands this many steps (or an even number more) into its beat
const LEN = { quick: 2, hit: 4, skip: 4, intro: 8, outro: 12 };
const MAX_STEPS = 176;           // about 44 seconds
const MAX_BIG = 3;
const LINE_STEPS = 6;            // one "what if" line
const LINE_MOVES = 3;

const cap = (score) => Math.max(-1200, Math.min(1200, score));
const other = (c) => (c === 'w' ? 'b' : 'w');

/**
 * @param {object} game
 * @param {string} game.startFen
 * @param {string[]} game.moves   UCI
 * @param {'w'|'b'} game.color    the player's side
 * @param {'win'|'loss'|'draw'|null} game.result
 * @param {string} [game.reason]
 * @param {string} [game.opponent]     shown on the title card
 * @param {number|null} [game.rating]  the opponent's rating, or null to leave it out
 * @param {object} engine
 * @param {(ply: number) => Promise<{score:number,best:string|null,pv:string[]}|null>} engine.analyze
 * @param {(ply: number) => Promise<{move:string,score:number,line:string[]}[]>} engine.ideas
 * @param {(share: number) => void} [onProgress]
 */
export async function planVideo(game, engine, onProgress = () => {}) {
  const chess = new Chess(game.startFen);
  const plies = [];
  const positions = [positionMap(chess)];
  const fens = [chess.fen()];
  for (const u of game.moves) {
    const m = applyUci(chess, u);
    if (!m) break;
    const enemyKing = findKing(chess, chess.turn());
    plies.push({
      i: plies.length, uci: u, from: m.from, to: m.to, color: m.color, piece: m.piece,
      captured: m.captured || null, captureSquare: m.captured ? (m.flags.includes('e') ? m.to[0] + m.from[1] : m.to) : null,
      promotion: m.promotion || null, flags: m.flags, san: m.san,
      check: chess.inCheck(), mate: chess.isCheckmate(), enemyKing,
      checkers: chess.inCheck() ? chess.attackers(enemyKing, m.color) : [],
    });
    positions.push(positionMap(chess));
    fens.push(chess.fen());
  }
  const n = plies.length;

  const analysis = [];
  for (let i = 0; i <= n; i++) {
    analysis.push((await engine.analyze(i)) || { score: 0, best: null, pv: [] });
    onProgress((0.85 * i) / Math.max(1, n));
  }
  rate(plies, analysis);

  const big = pickBig(plies);
  for (const [k, p] of big.entries()) {
    p.kind = 'big';
    p.lines = await findLines(p, fens[p.i], await engine.ideas(p.i));
    onProgress(0.85 + (0.15 * (k + 1)) / big.length);
  }

  fit(plies);
  return { ...layOut(plies, positions, game), positions, orientation: game.color };
}

function findKing(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p?.type === 'k' && p.color === color) return p.square;
  return null;
}

/** Works out what each move did, and how much it matters. */
function rate(plies, analysis) {
  const n = plies.length;
  const ends = plies[n - 1]?.mate;
  const winner = ends ? plies[n - 1].color : null;
  // Where the winner's forced mate starts: from here on it was always there.
  let mateStart = -1;
  if (ends) {
    for (let i = n - 1; i >= 0 && isMate(analysis[i].score); i--) if (plies[i].color === winner) mateStart = i;
    // Check after check until mate is a plan too, even one too deep for the engine to see.
    let chase = n - 1;
    while (chase >= 2 && plies[chase - 2].check) chase -= 2;
    if (chase < n - 1 && (mateStart < 0 || chase < mateStart)) mateStart = chase;
    // The engine may have missed it, or failed. The last move is mate either way.
    if (mateStart < 0) mateStart = n - 1;
  }

  for (const p of plies) {
    const before = analysis[p.i], after = analysis[p.i + 1];
    const mine = cap(-after.score);
    p.drop = before.best === p.uci ? 0 : Math.max(0, cap(before.score) - mine);
    p.value = p.captured ? POINTS[p.captured] : 0;
    const inPlan = mateStart >= 0 && p.i >= mateStart && p.color === winner;
    const next = plies[p.i + 1];
    const given = POINTS[p.promotion || p.piece] - p.value;
    p.sacrifice = Boolean(p.piece !== 'k' && next?.captureSquare === p.to && given >= 2
      && ((mine >= 0 && p.drop < 120) || inPlan));
    p.blunder = !inPlan && p.drop >= 250 && cap(before.score) > -500 && mine < 500;
    p.matePlan = p.i === mateStart && p.i < n - 1;
    p.toMate = inPlan ? Math.floor((n - 1 - p.i) / 2) + 1 : null;

    let w = p.value * 3 + (p.captured ? 6 : 0) + (p.check ? 12 : 0) + (p.promotion ? 30 : 0);
    if (/[kq]/.test(p.flags)) w += 4;
    if (p.sacrifice) w += 45 + given * 4;
    if (p.blunder) w += 25 + p.drop / 25;
    if (p.matePlan) w += 60;
    if (p.toMate) w += 20;
    if (p.mate) w = 1000;
    p.weight = w;
    p.kind = p.mate ? 'mate' : p.captured || p.check || p.promotion || p.toMate ? 'hit' : 'quick';
  }
  // A quiet move right before a loud one is part of the story.
  for (const p of plies) if (p.kind === 'quick') p.weight += Math.min(5, (plies[p.i + 1]?.weight || 0) / 20);
}

/** The two or three moments that get the full treatment, spread over the game. */
function pickBig(plies) {
  const picks = [];
  const worthIt = plies
    .filter((p) => !p.mate && (p.sacrifice || p.blunder || p.matePlan || p.value >= 9 || p.weight >= 40))
    .sort((a, b) => b.weight - a.weight);
  for (const p of worthIt) {
    if (picks.length === MAX_BIG) break;
    if (picks.every((q) => Math.abs(q.i - p.i) > 1)) picks.push(p);
  }
  return picks.sort((a, b) => a.i - b.i);
}

/** Up to two other good moves, each with how the game could have gone on. */
function findLines(p, fen, ideas) {
  const best = ideas[0]?.score ?? 0;
  const lines = [];
  for (const idea of ideas) {
    if (idea.move === p.uci || lines.length === 2) continue;
    // A clearly bad move is no temptation, unless there is nothing else to show.
    if (lines.length && cap(best) - cap(idea.score) > 400) continue;
    const c = new Chess(fen);
    const moves = [];
    for (const u of idea.line.slice(0, LINE_MOVES)) {
      const m = applyUci(c, u);
      if (!m) break;
      moves.push({ from: m.from, to: m.to, piece: m.piece, color: m.color, captured: m.captured || null, promotion: m.promotion || null, san: m.san });
    }
    if (moves.length) lines.push({ moves });
  }
  return lines;
}

const bigSteps = (p) => 2 + p.lines.length * LINE_STEPS + 3 + 7;

function steps(plies) {
  let total = LEN.intro + LEN.outro;
  let skipping = false;
  for (const p of plies) {
    if (p.kind === 'skip') {
      if (!skipping) total += LEN.skip;
      skipping = true;
      continue;
    }
    skipping = false;
    total += p.kind === 'big' ? bigSteps(p) : p.kind === 'mate' ? 16 : LEN[p.kind];
  }
  return total;
}

/** Shortens or skips the least interesting moves until the video is short enough. */
function fit(plies) {
  const order = plies.filter((p) => p.i >= 4 && ['quick', 'hit'].includes(p.kind)).sort((a, b) => a.weight - b.weight || a.i - b.i);
  const queue = [...order.filter((p) => p.kind === 'quick'), ...order.filter((p) => p.kind === 'hit')];
  for (const p of queue) {
    if (steps(plies) <= MAX_STEPS) break;
    if (p.kind === 'hit') p.kind = 'quick';
    else p.kind = 'skip';
  }
  if (steps(plies) > MAX_STEPS) {
    for (const p of queue) {
      if (steps(plies) <= MAX_STEPS) break;
      if (p.kind === 'quick') p.kind = 'skip';
    }
  }
  // Skipping one or two moves saves nothing.
  for (let i = 0; i < plies.length;) {
    let j = i;
    while (plies[j]?.kind === 'skip') j++;
    if (j - i > 0 && j - i < 3) for (let k = i; k < j; k++) plies[k].kind = 'quick';
    i = Math.max(j, i + 1);
  }
}

/** Puts everything on the clock. Times in the result are in seconds. */
function layOut(plies, positions, game) {
  const beats = [];
  const captions = [];
  const cues = [];    // sounds: { t, name }
  const freezes = []; // when the music holds its breath: { t0, t1, slam }
  let at = 0;
  const say = (from, to, top, bottom, tone) => captions.push({ t0: from * STEP, t1: to * STEP, top, bottom, tone });
  const words = captionWriter(game);

  say(1, LEN.intro + 3, ...words.title());
  beats.push({ type: 'intro', t0: 0, t1: LEN.intro * STEP });
  at = LEN.intro;
  let quietUntil = LEN.intro + 3;

  for (let i = 0; i < plies.length;) {
    const p = plies[i];
    if (p.kind === 'skip') {
      let j = i;
      while (plies[j]?.kind === 'skip') j++;
      beats.push({ type: 'skip', t0: at * STEP, t1: (at + LEN.skip) * STEP, from: i, to: j });
      const moves = Math.ceil((j - i) / 2);
      if (moves > 1 && at >= quietUntil) say(at, at + LEN.skip + 1, `${moves} MOVES`, 'LATER', p.color);
      at += LEN.skip;
      i = j;
      continue;
    }
    const beat = { type: 'move', kind: p.kind, ply: p, t0: at * STEP, lines: [] };
    let len = LEN[p.kind];
    let landAt = at + LAND;
    if (p.kind === 'big' || p.kind === 'mate') {
      let s = at + 2;
      for (const [k, line] of (p.lines || []).entries()) {
        beat.lines.push({ ...line, t0: s * STEP, t1: (s + LINE_STEPS) * STEP });
        say(s, s + LINE_STEPS - 0.5, ...words.maybe(line.moves[0], k));
        s += LINE_STEPS;
      }
      beat.liftAt = s * STEP;
      landAt = s + (p.kind === 'mate' ? 5 : 3);
      len = p.kind === 'mate' ? 16 : bigSteps(p);
      freezes.push({ t0: beat.t0, t1: landAt * STEP, slam: landAt * STEP });
      if (p.kind === 'big') say(landAt, at + len, ...words.big(p));
      quietUntil = at + len + 1;
    } else if (p.kind === 'hit' && at >= quietUntil) {
      const text = words.hit(p);
      if (text) {
        say(landAt, landAt + 5, ...text);
        quietUntil = landAt + 6;
      }
    }
    beat.land = landAt * STEP;
    beat.t1 = (at + len) * STEP;
    beats.push(beat);
    cues.push(...moveSounds(p).map((name) => ({ t: beat.land, name })));
    at += len;
    i++;
  }

  const last = plies[plies.length - 1];
  beats.push({ type: 'outro', t0: at * STEP, t1: (at + LEN.outro) * STEP });
  const mateBeat = beats.find((b) => b.kind === 'mate');
  if (mateBeat) say(mateBeat.land / STEP + 1, at + 1, 'CHECK', 'MATE', last.color);
  say(at + 1, at + LEN.outro, ...words.ending());
  if (!mateBeat && game.result) cues.push({ t: at * STEP + STEP, name: game.result });
  return { beats, captions, cues, freezes, duration: (at + LEN.outro) * STEP, result: game.result };
}

function moveSounds(p) {
  const names = [p.captured ? 'capture' : /[kq]/.test(p.flags) ? 'castle' : 'move'];
  if (p.promotion) names.push('promote');
  if (p.mate) names.push('mate');
  else if (p.check) names.push('check');
  return names;
}

/** Writes the big words. Only says what really happened, and avoids repeating itself. */
function captionWriter(game) {
  const used = {};
  const next = (key, list) => list[Math.min(list.length - 1, (used[key] = (used[key] ?? -1) + 1))];
  const NAME = (t) => pieceName(t).toUpperCase();
  const you = (c) => c === game.color;
  const opponent = (game.opponent || 'the coach').toUpperCase();

  return {
    title: () => [`YOU VS ${opponent}`, game.rating ? `RATED ${game.rating}` : 'A REAL GAME', other(game.color)],
    maybe: (m, k) => {
      const lead = k === 0 ? 'MAYBE' : 'OR';
      if (m.san.includes('#')) return [lead, 'CHECKMATE?', m.color];
      if (m.san.startsWith('O-O')) return [lead, 'CASTLE?', m.color];
      if (m.captured) return [`${lead} TAKE`, `THE ${NAME(m.captured)}?`, m.color];
      if (m.san.includes('+')) return [lead, 'A CHECK?', m.color];
      return [lead, `${NAME(m.piece)} HERE?`, m.color];
    },
    big: (p) => {
      if (p.sacrifice) return [`${NAME(p.piece)}`, 'SACRIFICE', p.color];
      if (p.matePlan) return ['NO WAY', 'OUT', p.color];
      if (p.blunder) {
        return p.captured
          ? next('greedy', [['A GREEDY', 'MISTAKE', p.color], ['ANOTHER', 'MISTAKE', p.color]])
          : next('quiet', [['ONE QUIET', 'MISTAKE', p.color], ['ANOTHER', 'MISTAKE', p.color]]);
      }
      if (p.captured) return [`${NAME(p.piece)} TAKES`, NAME(p.captured), p.color];
      return [you(p.color) ? 'YOU' : opponent, 'STRIKES', p.color];
    },
    hit: (p) => {
      if (p.promotion) return ['A NEW', NAME(p.promotion), p.color];
      if (p.value >= 5) return [`${NAME(p.piece)} TAKES`, NAME(p.captured), p.color];
      if (p.check) return next('check', [['CHECK', '', p.color], ['CHECK', 'AGAIN', p.color], null]);
      return null;
    },
    ending: () => {
      const tone = game.result === 'loss' ? other(game.color) : game.color;
      const sub = game.rating ? `VS ${opponent} · ${game.rating}` : `VS ${opponent}`;
      if (game.result === 'win') return ['YOU WIN', sub, tone];
      if (game.result === 'loss') return [`${opponent} WINS`, game.rating ? `RATED ${game.rating}` : 'THIS TIME', tone];
      if (game.result === 'draw') return ['A DRAW', sub, tone];
      return ['TO BE', 'CONTINUED', tone];
    },
  };
}
