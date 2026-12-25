// Puzzle progress: the rating, counts and history, and what changes them.
// Every change is a small event, so the same change can be made here at once
// and in the player's account later (see supabase/migrations/*_puzzle_progress.sql,
// which applies events the same way).

import * as online from './online.js';

export const MIN_RATING = 400;
export const MAX_RATING = 3000;
const SEEN_LIMIT = 1500;
const HISTORY_LIMIT = 30;
const BATCH = 100;

export const FRESH = {
  rating: 1200,
  started: false,  // has the player chosen a starting rating?
  sinceStart: 0,   // puzzles since then; the rating moves faster at first
  games: 0,
  solved: 0,
  failed: 0,
  streak: 0,
  bestStreak: 0,
  seen: [],        // recent puzzle ids, so puzzles don't repeat too soon
  history: [],     // last results: { id, result: 'win'|'loss'|'assist', delta, rating }
};
const KEYS = Object.keys(FRESH);

export const clampRating = (r) => Math.min(MAX_RATING, Math.max(MIN_RATING, r));
const copy = (from) => structuredClone(Object.fromEntries(KEYS.map((k) => [k, from[k]])));

/** Makes one change to the progress in `state`. */
function apply(state, ev) {
  if (ev.kind === 'result') {
    state.rating = clampRating(state.rating + ev.delta);
    state.games += 1;
    state.sinceStart += 1;
    if (ev.result === 'loss') {
      state.failed += 1;
      state.streak = 0;
    } else {
      state.solved += 1;
      state.streak += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
    }
    state.seen = [...state.seen, ev.id].slice(-SEEN_LIMIT);
    state.history = [{ id: ev.id, result: ev.result, delta: ev.delta, rating: ev.rating }, ...state.history].slice(0, HISTORY_LIMIT);
  } else if (ev.kind === 'start') {
    if (state.started) return;  // only once; starting over takes a reset
    state.rating = clampRating(ev.rating);
    state.started = true;
    state.sinceStart = 0;
  } else if (ev.kind === 'reset') {
    Object.assign(state, structuredClone(FRESH));
  } else if (ev.kind === 'import') {
    // Progress made before logging in: kept if the account has none, or less.
    if ((!state.games && !state.started) || ev.progress.games > state.games) Object.assign(state, structuredClone(ev.progress));
  }
}

/**
 * Keeps the progress in the player's account. Changes wait in `state.sync.pending`
 * (saved on this device) until the account has them, so playing offline is fine.
 * Each has a number that only goes up, so sending one twice counts it once.
 */
export class Progress {
  /** getState: the app's state. save: stores it on this device. onChange: redraw. */
  constructor({ getState, save, onChange }) {
    Object.assign(this, { getState, save, onChange });
    this.status = 'out';  // 'out' (not logged in) | 'saving' | 'saved' | 'waiting'
    this.running = false;
    this.again = false;
  }

  get sync() {
    const s = this.getState();
    return (s.sync ||= { device: newId(), owner: null, n: 0, pending: [] });
  }

  start() {
    if (!online.available) return;
    online.onAuth(() => this.send());
    addEventListener('online', () => this.send());
    document.addEventListener('visibilitychange', () => !document.hidden && this.send());
    this.send();
  }

  record(ev) {
    const state = this.getState();
    apply(state, ev);
    // Before the first login nothing needs to wait: the whole progress goes up then.
    if (this.sync.owner) this.queue(ev);
    this.save();
    this.send();
  }

  queue(ev) {
    const { sync } = this;
    sync.n += 1;
    sync.pending.push({ ...ev, n: sync.n });
  }

  /** The account is gone; what's on this device can go into a new one. */
  forgetAccount() {
    Object.assign(this.sync, { owner: null, pending: [] });
    this.save();
    this.setStatus('out');
  }

  setStatus(status) {
    this.status = status;
    this.onChange();
  }

  /** Sends what's waiting and gets the account's latest progress. */
  async send() {
    if (!online.available || !online.remembered()) {
      if (this.status !== 'out') this.setStatus('out');
      return;
    }
    if (this.running) { this.again = true; return; }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.sendOnce();
      } while (this.again || (this.status !== 'out' && this.sync.pending.length));
    } catch (err) {
      console.warn('Puzzle progress not saved to the account yet', err);
      this.setStatus('waiting');
    } finally {
      this.running = false;
    }
  }

  async sendOnce() {
    const uid = await online.userId();
    if (!uid) return this.setStatus('out');
    const { sync } = this;
    if (sync.owner !== uid) {
      const state = this.getState();
      const mine = sync.owner === null && (state.games > 0 || state.started);
      Object.assign(sync, { owner: uid, pending: [] });
      if (mine) this.queue({ kind: 'import', progress: copy(state) });
      this.save();
    }
    if (sync.pending.length) this.setStatus('saving');
    const batch = sync.pending.slice(0, BATCH);
    const latest = await online.rpc('sync_puzzles', { device: sync.device, events: batch });
    if (sync.owner !== uid) return;  // the account was deleted meanwhile
    const last = batch.at(-1)?.n ?? 0;
    sync.pending = sync.pending.filter((ev) => ev.n > last);
    const state = this.getState();
    Object.assign(state, copy(latest));
    for (const ev of sync.pending) apply(state, ev);  // made while this was on its way
    this.save();
    this.setStatus(sync.pending.length ? 'saving' : 'saved');
  }
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}
