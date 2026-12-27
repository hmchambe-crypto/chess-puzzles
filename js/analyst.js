// The strong engine behind the analysis board: Stockfish, in a worker on this
// device. If it can't load, the coach's own engine (js/engine.js) stands in.
//
// Scores are centipawns for the side to move, with mates counted like
// js/engine.js does (MATE minus the number of half-moves).

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { EngineClient } from './engine-client.js';

const WORKER = new URL('./vendor/stockfish-19-lite-single.js', import.meta.url);
const START_MS = 25000;  // it's downloaded the first time

/** One "info" line from the engine -> { rank, depth, score, line }, or null if it isn't a full result. */
export function parseInfo(text) {
  const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!.*bound).*? pv (.+)$/.exec(text);
  if (!m) return null;
  const n = Number(m[4]);
  const score = m[3] === 'cp' ? n : n > 0 ? MATE - (2 * n - 1) : -MATE - 2 * n;
  return { depth: Number(m[1]), rank: Number(m[2]), score, line: m[5].trim().split(/\s+/) };
}

const keyOf = (fen) => fen.split(' ').slice(0, 4).join(' ');
/** Jobs of these groups wait for the others: checking a whole game, then studying finished games in the background. */
const WAITS = { game: 1, study: 2 };
const turn = (job) => WAITS[job.group] || 0;

export class Analyst {
  constructor() {
    this.jobs = [];
    this.now = null;       // the job being worked on
    this.cache = new Map();
    this.ready = null;
  }

  /** Starts the engine. Resolves to false if it can't run here. */
  start() {
    return (this.ready ||= new Promise((resolve) => {
      const fail = (why) => {
        console.warn('Stockfish is not available, using the built-in engine', why);
        this.worker?.terminate();
        this.worker = null;
        this.backup ||= new EngineClient();
        clearTimeout(timer);
        resolve(false);
        this.now?.fail?.();
      };
      const timer = setTimeout(() => fail('it took too long to load'), START_MS);
      try {
        this.worker = new Worker(WORKER);
      } catch (err) {
        fail(err);
        return;
      }
      this.worker.onerror = (e) => fail(e.message);
      this.worker.onmessage = (e) => {
        const text = String(e.data);
        if (text === 'uciok') {
          clearTimeout(timer);
          resolve(true);
        } else this.now?.hear?.(text);
      };
      this.worker.postMessage('uci');
    }));
  }

  /**
   * Looks at a position. Resolves to { lines: [{ move, score, line }], depth }, best move
   * first, or null if it was dropped. onUpdate gets the same while it is still thinking.
   *   lines, ms, depth   how many moves to compare, and how long to look
   *   group              jobs of one group can be dropped together; 'game' ones wait for the others,
   *                      and 'study' ones for those, even when one has started
   */
  look(fen, { lines = 3, ms = 1500, depth = 18, group = 'coach', onUpdate = null } = {}) {
    if (new Chess(fen).isGameOver()) return Promise.resolve({ lines: [], depth: 0, over: true });
    const known = this.cache.get(keyOf(fen));
    if (known && known.ms >= ms && known.want >= lines) return Promise.resolve(known);
    // Already being looked at closely enough: share the answer.
    const same = [this.now, ...this.jobs].find((j) => j && !j.dropped && j.fen === fen && j.ms >= ms && j.want >= lines);
    if (same) {
      if (onUpdate) same.updates.push(onUpdate);
      if (group !== same.group) same.keep = true;
      return same.promise;
    }
    const job = { fen, want: lines, ms, depth, group, updates: onUpdate ? [onUpdate] : [] };
    job.promise = new Promise((resolve) => { job.resolve = resolve; });
    this.line(job);
    // Something on screen is waiting: a finished game can be studied afterwards.
    if (this.now?.group === 'study' && turn(job) < turn(this.now) && !this.now.dropped && !this.now.again) {
      this.now.again = true;
      this.worker?.postMessage('stop');
    }
    this.work();
    return job.promise;
  }

  /** Puts a job in the line, behind those of its own kind and ahead of the ones that wait. */
  line(job) {
    const i = this.jobs.findIndex((j) => turn(j) > turn(job));
    if (i < 0) this.jobs.push(job);
    else this.jobs.splice(i, 0, job);
  }

  /** Forgets the jobs of a group, stopping the one that is running. */
  drop(group) {
    const gone = (j) => j.group === group && !j.keep;
    for (const j of this.jobs.filter(gone)) j.resolve(null);
    this.jobs = this.jobs.filter((j) => !gone(j));
    if (this.now && gone(this.now) && !this.now.dropped) {
      this.now.dropped = true;
      this.now.resolve(null);
      this.worker?.postMessage('stop');
    }
  }

  async work() {
    if (this.now || !this.jobs.length) return;
    const job = (this.now = this.jobs.shift());
    let result = null;
    try {
      const strong = await this.start();
      if (!job.dropped) {
        if (strong) result = await this.askStockfish(job);
        if (!result && !job.dropped) result = await this.askBackup(job);
      }
    } catch (err) {
      console.warn(err);
    }
    if (result && !job.dropped && !job.again) {
      Object.assign(result, { ms: job.ms, want: job.want });
      if (this.cache.size > 600) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(keyOf(job.fen), result);
    }
    this.now = null;
    if (job.again && !job.dropped) {
      job.again = false;
      this.line(job);
    } else job.resolve(job.dropped ? null : result);
    this.work();
  }

  askStockfish(job) {
    return new Promise((resolve) => {
      const found = [];
      let depth = 0;
      const result = () => ({ lines: found.filter(Boolean).map((f) => ({ move: f.line[0], score: f.score, line: f.line })), depth });
      job.fail = () => resolve(null);  // the engine broke down
      job.hear = (text) => {
        if (text.startsWith('bestmove')) return resolve(found[0] ? result() : null);
        const info = parseInfo(text);
        if (!info) return;
        found[info.rank - 1] = info;
        depth = info.depth;
        if (job.updates.length && depth >= 8 && info.rank === Math.min(job.want, found.length)) for (const f of job.updates) f(result());
      };
      const say = (t) => this.worker.postMessage(t);
      say(`setoption name MultiPV value ${job.want}`);
      say(`position fen ${job.fen}`);
      say(`go depth ${job.depth} movetime ${job.ms}`);
    });
  }

  async askBackup(job) {
    this.backup ||= new EngineClient();
    const list = await this.backup.request('ideas', { startFen: job.fen, moves: [], count: job.want, depth: 5, timeMs: Math.min(job.ms, 1500), pvLength: 6 });
    return list?.length ? { lines: list, depth: 5, weak: true } : null;
  }
}
