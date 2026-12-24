// The app's sounds, built from scratch with Web Audio: wooden knocks for moves
// and small chimes for events. No audio files, so they work offline.

let ctx = null;
let out = null;    // everything goes through one volume + limiter chain
let noise = null;

let enabled = true;
let listening = false;  // the microphone is in use

function setup() {
  if (ctx) return;
  build(new (window.AudioContext || window.webkitAudioContext)(), true);
}

/**
 * By default iPadOS treats web sounds as background noise: silent mode mutes
 * them. "playback" makes them count like a video or a song. The microphone
 * doesn't work with that, so it goes back to "auto" while listening.
 */
function setSession() {
  if (!navigator.audioSession) return;
  try {
    navigator.audioSession.type = enabled && !listening ? 'playback' : 'auto';
  } catch {
    // Not supported here.
  }
}

/** Tells the sounds that voice input is starting or has ended. */
export function setListening(on) {
  listening = on;
  setSession();
}

/** Follows the "Play sounds" setting. When off, the app leaves other apps' music alone. */
export function setEnabled(on) {
  enabled = on;
  setSession();
  if (!on) reset();
}

function reset() {
  ctx?.close().catch(() => {});
  ctx = null;
}

/** Points the sounds at an audio context and builds what they share. `loud` is for the app itself; videos have their own mix. */
function build(context, loud = false) {
  ctx = context;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(limiter);
  if (loud) {
    // Rounds off the loudest peaks, so the sounds can be turned up without crackling.
    const soft = ctx.createWaveShaper();
    soft.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 1.6) / Math.tanh(1.6));
    limiter.connect(soft).connect(ctx.destination);
  } else {
    limiter.connect(ctx.destination);
  }

  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // A short echo, like a small room, so the knocks don't sound dry.
  const len = Math.floor(ctx.sampleRate * 0.35);
  const room = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const r = room.getChannelData(ch);
    for (let i = 0; i < len; i++) r[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 5;
  }
  const echo = ctx.createConvolver();
  echo.buffer = room;
  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  out.connect(echo).connect(wet).connect(limiter);
}

// Browsers only allow audio after a touch or key press, and iPadOS can pause it
// again at any time, so every touch makes sure it runs. Resolves when it does.
function unlock() {
  try {
    setSession();
    setup();
    return ctx.state === 'running' ? Promise.resolve() : ctx.resume();
  } catch (err) {
    return Promise.reject(err);
  }
}
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
  addEventListener(type, () => { if (enabled) unlock().catch(() => {}); }, { capture: true, passive: true });
}
// After the app has been in the background, iPadOS can leave the old audio
// "running" but silent. Start over with a new one.
document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

// ---------- Building blocks (t is the start time in seconds) ----------

function envelope(t, attack, duration, gain) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  g.connect(out);
  return g;
}

function tone(t, freq, duration, gain, { type = 'sine', to = freq, attack = 0.003 } = {}) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  osc.connect(envelope(t, attack, duration, gain));
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

function hiss(t, freq, duration, gain, q = 1) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  src.connect(f).connect(envelope(t, 0.001, duration, gain));
  src.start(t, Math.random() * 0.5, duration + 0.02);
}

/** Wood on wood. */
function knock(t, pitch = 1, gain = 1) {
  hiss(t, 2400 * pitch, 0.03, 0.5 * gain, 0.8);
  tone(t, 310 * pitch, 0.1, 0.5 * gain, { to: 250 * pitch, attack: 0.001 });
  tone(t, 790 * pitch, 0.06, 0.24 * gain, { attack: 0.001 });
  tone(t, 1480 * pitch, 0.035, 0.12 * gain, { attack: 0.001 });
}

function bell(t, freq, duration, gain) {
  tone(t, freq, duration, gain);
  tone(t, freq * 2.01, duration * 0.6, gain * 0.35);
  tone(t, freq * 3.9, duration * 0.25, gain * 0.15);
}

const SOUNDS = {
  move: (t) => knock(t, 0.96 + Math.random() * 0.1),
  capture: (t) => {
    knock(t, 1.35, 1.1);
    hiss(t + 0.005, 3800, 0.09, 0.45, 0.6);
    tone(t, 120, 0.16, 0.6, { to: 60, attack: 0.002 });
    knock(t + 0.085, 0.8, 0.5);
    knock(t + 0.16, 1.1, 0.22);
  },
  castle: (t) => {
    knock(t, 1);
    knock(t + 0.13, 0.82, 0.9);
  },
  check: (t) => {
    bell(t + 0.05, 784, 0.3, 0.26);
    bell(t + 0.17, 1175, 0.5, 0.3);
  },
  promote: (t) => [523, 659, 784, 1047].forEach((f, i) => bell(t + 0.05 + i * 0.075, f, 0.45, 0.2)),
  mate: (t) => {
    [147, 220, 294, 349].forEach((f) => tone(t + 0.05, f, 1.3, 0.17, { type: 'triangle', attack: 0.01 }));
    bell(t + 0.05, 1175, 0.6, 0.2);
    // The king falls over (see Board.strikeKing).
    knock(t + 0.75, 0.6, 1);
    knock(t + 0.87, 0.7, 0.45);
    knock(t + 0.95, 0.75, 0.2);
  },
  solved: (t) => {
    bell(t, 659, 0.35, 0.2);
    bell(t + 0.11, 988, 0.6, 0.24);
  },
  wrong: (t) => {
    // Not lower than this: small speakers can't play deep notes.
    tone(t, 330, 0.16, 0.26, { type: 'triangle' });
    tone(t + 0.15, 247, 0.28, 0.28, { type: 'triangle' });
  },
  win: (t) => [[523, 0], [659, 0.13], [784, 0.26], [1047, 0.42]].forEach(([f, d]) => bell(t + d, f, 0.8, 0.22)),
  loss: (t) => [[392, 0], [330, 0.2], [262, 0.4]].forEach(([f, d]) => tone(t + d, f, 0.55, 0.24, { type: 'triangle', attack: 0.01 })),
  lowtime: (t) => [0, 0.16, 0.32].forEach((d) => tone(t + d, 1320, 0.09, 0.22, { type: 'triangle' })),
  draw: (t) => [[440, 0], [440, 0.2]].forEach(([f, d]) => bell(t + d, f, 0.4, 0.2)),
};

/** Names and labels for the "hear them" buttons in Settings. */
export const SOUND_LIST = [
  ['move', 'Move'], ['capture', 'Capture'], ['castle', 'Castle'], ['check', 'Check'], ['promote', 'Promotion'],
  ['mate', 'Checkmate'], ['solved', 'Puzzle solved'], ['wrong', 'Wrong move'], ['win', 'Win'], ['loss', 'Loss'], ['draw', 'Draw'], ['lowtime', 'Low on time'],
];

// How much to turn each sound up, so they are all about equally loud.
const LEVELS = {
  move: 7, capture: 4, castle: 2.8, check: 1.7, promote: 2.4, mate: 1.7,
  solved: 2, wrong: 2.6, win: 1.8, loss: 2.4, draw: 2.5, lowtime: 5,
};

/** Plays a sound from the list, `delay` ms from now. Resolves with whether it could play. */
export async function play(name, delay = 0) {
  const asked = performance.now();
  try {
    if (!ctx || ctx.state !== 'running') {
      await Promise.race([unlock(), new Promise((r) => setTimeout(r, 400))]);
      if (ctx.state !== 'running') return false;
    }
    // Keep to the time asked for, even if the audio had to wake up first.
    const wait = Math.max(0, delay - (performance.now() - asked)) / 1000;
    const master = out;
    out = ctx.createGain();
    out.gain.value = LEVELS[name];
    out.connect(master);
    const volume = out;
    setTimeout(() => volume.disconnect(), wait * 1000 + 3000);  // longer than any sound
    try {
      SOUNDS[name](ctx.currentTime + 0.005 + wait);
    } finally {
      out = master;
    }
    return true;
  } catch {
    return false;  // audio not available
  }
}

/**
 * Puts sounds into another audio context, for the soundtrack of a video.
 * @param {BaseAudioContext} context
 * @param {{ t: number, name: string }[]} cues  t is in seconds
 */
export function schedule(context, cues) {
  const live = [ctx, out, noise];
  try {
    build(context);
    for (const { t, name } of cues) SOUNDS[name](t);
  } finally {
    [ctx, out, noise] = live;
  }
}

/** Which sounds a chess.js move makes. */
export function soundsFor(move) {
  const names = [];
  if (move.captured) names.push('capture');
  else if (/[kq]/.test(move.flags || '')) names.push('castle');
  else names.push('move');
  if (move.promotion) names.push('promote');
  if (move.san?.includes('#')) names.push('mate');
  else if (move.san?.includes('+')) names.push('check');
  return names;
}

export function playMove(enabled, move, delay = 0) {
  if (!enabled || !move) return;
  for (const name of soundsFor(move)) play(name, delay);
}
