// The app's sounds, built from scratch with Web Audio: wooden knocks for moves
// and small chimes for events. No audio files, so they work offline.

let ctx = null;
let out = null;    // everything goes through one volume + limiter chain
let noise = null;

function setup() {
  if (ctx) return;
  build(new (window.AudioContext || window.webkitAudioContext)());
}

/** Points the sounds at an audio context and builds what they share. */
function build(context) {
  ctx = context;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(limiter).connect(ctx.destination);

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
// again when the app is in the background, so every touch makes sure it runs.
function unlock() {
  try {
    setup();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch {
    // Audio not available.
  }
}
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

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
    tone(t, 196, 0.16, 0.26, { type: 'triangle' });
    tone(t + 0.15, 147, 0.28, 0.28, { type: 'triangle' });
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

/** Plays a sound from the list, `delay` ms from now. */
export function play(name, delay = 0) {
  // Skip rather than queue while audio is blocked, or old sounds pile up.
  if (!ctx || ctx.state !== 'running') return;
  try {
    SOUNDS[name](ctx.currentTime + 0.005 + delay / 1000);
  } catch {
    // Audio not available.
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
