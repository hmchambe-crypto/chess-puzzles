// Learning from finished games: the engine goes through each one in the
// background, finds chances the player missed and moves that cost them, and
// turns the clearest into puzzles. Only runs once a game is over.
//
// The coach's own engine finds the moves that went wrong. The strong engine
// (js/analyst.js) then decides which of them make fair puzzles, and how many
// moves long (js/puzzle-maker.js). Without it, the coach's engine does both.

import { MATE } from './engine.js';
import { EngineClient } from './engine-client.js';
import { Chess } from './vendor/chess.js';
import { applyUci, wait } from './chess-util.js';
import { playLine } from './insight.js';
import { BOOK_COST, loadOpenings, readOpening } from './openings.js';
import { net, skillOfLine, tradeValue } from './skills.js';
import { WORTH, studyMove } from './puzzle-maker.js';

const QUICK = { depth: 4, timeMs: 250, pvLength: 5 };
const DEEP = { depth: 5, timeMs: 1500, pvLength: 5 };
const COST = 130;          // centipawns a move has to lose before it's worth a lesson
const DECIDED = 1000;      // scores beyond this count the same: won is won
const CLOSE = 60;          // moves within this of the best one are right answers too
const PUZZLES_PER_GAME = 4;
const LOOKED_AT = 8;       // moves per game that get the slower second look
const MIN_MOVES = 8;
const HARD = { ms: 900, depth: 16, group: 'study' };  // the strong engine's look at one position

const clamp = (score) => Math.max(-DECIDED, Math.min(DECIDED, score));

export class GameAnalyzer {
  /** busy() is true while the engine is needed for a timed game. onProgress(id) redraws. analyst is the strong engine. */
  constructor({ getState, save, learn, busy, onProgress, analyst = null }) {
    Object.assign(this, { getState, save, learn, busy, onProgress, analyst });
    this.running = false;
    this.progress = new Map();  // game id -> 0 to 1
  }

  get queue() {
    return (this.getState().gameQueue ||= []);
  }

  /** What was found in a game, or undefined. */
  summary(id) { return this.learn.d.games[id]; }
  waiting(id) { return this.queue.some((g) => g.id === id); }

  /** game: { id, moves (UCI), color, vs, result: 'win' | 'loss' | 'draw' }. startFen if it isn't the usual one, `at` if it was played some time ago. */
  add(game) {
    if (game.moves.length < MIN_MOVES || this.waiting(game.id)) return;
    this.getState().gameQueue = [...this.queue, game].slice(-10);
    this.save();
    this.run();
  }

  /** The game was reopened, so it isn't finished after all. */
  remove(id) {
    this.getState().gameQueue = this.queue.filter((g) => g.id !== id);
    this.learn.forgetGame(id);
  }

  async run() {
    if (this.running || !this.queue.length) return;
    this.running = true;
    this.engine ||= new EngineClient();
    try {
      while (this.queue.length) {
        const game = this.queue[0];
        const found = await this.study(game);
        if (found && this.waiting(game.id)) this.learn.gameDone(...found);
        this.progress.delete(game.id);
        this.getState().gameQueue = this.queue.filter((g) => g !== game && g.id !== game.id);
        this.save();
        this.onProgress(game.id);
      }
    } catch (err) {
      console.warn('Could not go through a game', err);
    } finally {
      this.running = false;
    }
  }

  async ask(type, args) {
    while (document.hidden || this.busy()) await wait(1000);
    return this.engine.request(type, args);
  }

  /** The strong engine's view of a position, for js/puzzle-maker.js. */
  look = async (fen, lines) => {
    while (document.hidden || this.busy()) await wait(1000);
    return this.analyst.look(fen, { ...HARD, lines, ms: lines > 1 ? HARD.ms : HARD.ms / 2 });
  };

  /** Can the strong engine be used? Not if it would have to be downloaded with no connection. */
  async strong() {
    if (!this.analyst || (!this.analyst.ready && navigator.onLine === false)) return false;
    return this.analyst.start().catch(() => false);
  }

  async study(game) {
    const { startFen, moves, color } = game;
    const at = (ply, type, opts) => this.ask(type, { startFen, moves: moves.slice(0, ply), ...opts });
    const step = (share) => { this.progress.set(game.id, share); this.onProgress(game.id); };
    const chess = new Chess(startFen);
    const fens = [chess.fen()];
    for (const m of moves) { if (!applyUci(chess, m)) return null; fens.push(chess.fen()); }

    // First look: how much did each of the player's moves lose?
    const quick = [];
    for (let ply = 0; ply <= moves.length; ply++) {
      quick[ply] = await at(ply, 'analyze', QUICK).catch(() => null);
      if (!this.waiting(game.id)) return null;
      if (ply % 4 === 0) step((ply / moves.length) * 0.7);
    }
    const mine = (ply) => fens[ply].split(' ')[1] === color;
    await loadOpenings();
    const opening = readOpening(moves, startFen);
    const slips = [];
    for (let ply = 1; ply < moves.length; ply++) {
      if (!mine(ply) || !quick[ply]?.best || quick[ply].best === moves[ply]) continue;
      const after = quick[ply + 1]?.best ? -quick[ply + 1].score : endScore(fens[ply + 1]);
      const cost = clamp(quick[ply].score) - clamp(after);
      if (cost <= BOOK_COST && opening?.[ply]?.book) continue;  // a known opening, even if it gives up a pawn
      if (cost >= COST) slips.push({ ply, cost });
    }
    slips.sort((a, b) => b.cost - a.cost);

    // Second look at the biggest ones, deep enough to be sure about them.
    const found = [];
    const look = slips.slice(0, LOOKED_AT);
    const strong = look.length > 0 && await this.strong();
    for (const [i, { ply }] of look.entries()) {
      step(0.7 + (i / look.length) * 0.3);
      const miss = await this.lookAt(game, fens, ply, at, quick, strong);
      if (!this.waiting(game.id)) return null;
      if (miss) found.push(miss);
    }
    found.sort((a, b) => b.cost - a.cost);
    const puzzles = found.filter((m) => m.puzzle).slice(0, PUZZLES_PER_GAME).map((m) => m.puzzle);
    const misses = found.map(({ puzzle, ...m }) => ({ ...m, puzzle: puzzles.includes(puzzle) ? puzzle.id : undefined }));
    const lesson = misses.find((m) => m.puzzle) || misses[0] || null;
    const { id, vs, result } = game;
    // How far behind the player was at their worst, for the badge for winning from there (js/badges.js).
    const low = Math.min(0, ...quick.map((q, ply) => (q?.best && mine(ply) ? clamp(q.score) : 0)));
    // A game brought over from another site (js/importer.js) counts on the day it was played.
    return [{ id, vs, color, result, misses: misses.length, puzzles: puzzles.length, lesson, low, ...(game.at ? { played: game.at } : {}) }, puzzles, misses];
  }

  /** One of the player's moves, closely: what it cost, which skill would have helped, and a puzzle if it makes a clear one. */
  async lookAt(game, fens, ply, at, quick, strong) {
    const { moves } = game;
    const fen = fens[ply];
    const played = moves[ply];
    let best, after, bad, made;
    const hard = strong ? await studyMove(this.look, fen, played).catch(() => null) : null;
    if (hard) {
      if (hard.drop < WORTH) return null;  // the coach's engine was wrong about this one
      ({ best, after, reply: bad, puzzle: made } = hard);
    } else {
      const ideas = await at(ply, 'ideas', { ...DEEP, count: 60 });
      const reply = await at(ply + 1, 'analyze', DEEP);
      if (!ideas?.length) return null;
      best = ideas[0];
      after = reply?.best ? -reply.score : endScore(fens[ply + 1]);
      bad = reply?.pv || [];
      const mate = best.score > MATE - 200;
      // A quick mate is only missed if the game wasn't still winning easily.
      const ok = ideas.filter((x) => (mate ? x.score > MATE - 200 && x.score >= best.score : x.score >= best.score - CLOSE) && x.move !== played).map((x) => x.move);
      // Clear enough to be a puzzle: one or two answers, or for a move that wasn't safe, not just about any move.
      const few = (chance) => ok.length && (chance ? ok.length <= 2 : ok.length <= Math.max(3, new Chess(fen).moves().length / 3));
      made = { moves: [best.move], ok, line: best.line, few };
    }
    const cost = clamp(Math.max(best.score, after)) - clamp(after);
    if (cost < COST && !hard) return null;

    // A chance they were given, or something they gave away?
    const before = quick[ply - 1] ? -quick[ply - 1].score : 0;
    const points = net(playLine(fen, best.line).moves.slice(0, 3), game.color);
    const wins = points >= 2 && (clamp(before) - clamp(after) < cost * 0.6 || points * 100 > cost * 0.6);
    let chance = best.score > MATE - 200 || wins || (best.score >= 100 && clamp(best.score) - clamp(before) >= 100);
    let skill = chance ? skillOfLine(fen, made?.line || best.line) : null;
    if (!skill && chance && !hard) return null;
    if (!skill) {
      chance = false;
      skill = await this.mistakeSkill(fen, ply, played, bad[0], at);
    }
    if (made?.few && !made.few(chance)) made = null;
    const sans = playLine(fen, [best.move]).moves[0];
    const line = { game: game.id, vs: game.vs, ply, kind: chance ? 'chance' : 'mistake', cost: Math.round(cost / 10) / 10,
      played: playLine(fen, [played]).moves[0].san, playedUci: played, best: sans.san, line: made?.line || best.line, bad: bad.slice(0, 3) };
    const puzzle = made ? {
      id: `own-${game.id}-${ply}`, fen: fens[ply - 1], moves: [moves[ply - 1], ...made.moves], ok: made.ok, rating: 0, themes: [], skill, own: line,
    } : undefined;
    return { s: skill, cost: line.cost, kind: line.kind, vs: game.vs, ply, fen, playedUci: played, played: line.played, bestUci: best.move, best: line.best, puzzle };
  }

  /** Which safety check would have avoided a mistake. */
  async mistakeSkill(fen, ply, played, reply, at) {
    const move = playLine(fen, [played]).moves[0];
    if (move.captured && tradeValue(new Chess(fen), move) < 0) return 'trade';
    // Would the same reply have worked before this move? Then the threat was already there.
    const threat = await at(ply, 'analyze', { ...QUICK, pass: true });
    if (threat?.best && threat.best === reply) return 'threat';
    return 'safe';
  }
}

/** Score of a finished position for the player who just moved. */
function endScore(fen) {
  return new Chess(fen).isCheckmate() ? MATE : 0;
}

/** A finished game's lesson in words: { title, text }. */
export function lessonText(m, skillName) {
  const n = Math.floor(m.ply / 2) + 1;
  return m.kind === 'chance'
    ? { title: `Missed chance: ${skillName}`, text: `On move ${n} you played ${m.played}, but there was something better.` }
    : { title: { threat: 'A threat you missed', trade: 'A trade that lost points' }[m.s] || 'A move that wasn’t safe', text: `On move ${n}, ${m.played} let them get ahead. There was a safer move.` };
}
