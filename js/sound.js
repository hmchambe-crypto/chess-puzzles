// The app's sounds, built from scratch with Web Audio: wooden knocks for moves
// and small chimes for events. No audio files, so they work offline.

let ctx = null;
let out = null;    // everything goes through one volume + limiter chain
let noise = null;

let enabled = true;

function setup() {
  if (ctx) return;
  build(new (window.AudioContext || window.webkitAudioContext)(), true);
}

/**
 * By default iPadOS treats web sounds as background noise: silent mode mutes
 * them. "playback" makes them count like a video or a song.
 */
function setSession() {
  if (!navigator.audioSession) return;
  try {
    navigator.audioSession.type = enabled ? 'playback' : 'auto';
  } catch {
    // Not supported here.
  }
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

/** Something heavy hitting the board: a crack, a boom small speakers can still play, then falling bits. `p` is about 1. */
function boom(t, p) {
  hiss(t, 2600, 0.07, 0.6, 0.5);
  hiss(t, 420 / p, 0.4 * p, 1, 0.5);
  hiss(t + 0.02, 160, 0.6 * p, 0.9, 0.7);
  tone(t, 210 / p, 0.45 * p, 0.7, { to: 48, attack: 0.002 });
  tone(t, 330 / p, 0.2, 0.3, { type: 'triangle', to: 90, attack: 0.002 });
  for (let i = 0; i < 5 + p * 5; i++) hiss(t + 0.16 + Math.random() * 0.6 * p, 1500 + Math.random() * 3000, 0.03, 0.14, 2);
}

/** Something falling fast, louder as it comes. */
function whoosh(t, length) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.4;
  f.frequency.setValueAtTime(1900, t);
  f.frequency.exponentialRampToValueAtTime(420, t + length);
  src.connect(f).connect(envelope(t, length * 0.94, length + 0.03, 0.42));
  src.start(t, 0, length + 0.05);
}

/**
 * A flying saucer at work: a wavering hum that climbs while it lifts a piece and comes
 * back down as it sets the piece on its new square. `k` below 1 is a quicker visit.
 */
function saucer(t, k) {
  const end = 1.74 * k;
  for (const [f, gain, type] of [[330, 0.2, 'sine'], [496, 0.09, 'triangle']]) {
    const osc = ctx.createOscillator(), wobble = ctx.createOscillator(), depth = ctx.createGain(), level = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.setValueAtTime(f, t + 0.62 * k);
    osc.frequency.exponentialRampToValueAtTime(f * 1.5, t + 1.02 * k);
    osc.frequency.setValueAtTime(f * 1.5, t + 1.34 * k);
    osc.frequency.exponentialRampToValueAtTime(f, t + end);
    wobble.frequency.value = 11;
    depth.gain.value = f * 0.06;
    wobble.connect(depth).connect(osc.frequency);
    // It fades in as the saucer flies up, holds, and fades as the piece touches down.
    level.gain.value = 0.0001;
    level.gain.setValueAtTime(0.0001, t + 0.1 * k);
    level.gain.exponentialRampToValueAtTime(gain, t + 0.55 * k);
    level.gain.setValueAtTime(gain, t + end - 0.1);
    level.gain.exponentialRampToValueAtTime(0.0001, t + end + 0.12);
    osc.connect(level).connect(out);
    for (const o of [osc, wobble]) {
      o.start(t);
      o.stop(t + end + 0.2);
    }
  }
}

/**
 * Sunlight burning a piece away: a bright note that climbs, a sizzle, and crackles
 * as it turns to ash. `k` below 1 is a quicker burn.
 */
function sunbeam(t, k) {
  const length = 0.62 * k;
  tone(t, 740, length, 0.16, { to: 1480, attack: 0.03 });
  tone(t, 1110, length * 0.9, 0.07, { type: 'triangle', to: 2220, attack: 0.03 });
  hiss(t + 0.05 * k, 5200, length, 0.3, 0.7);
  for (let i = 0; i < 9; i++) hiss(t + (0.1 + Math.random() * 0.6) * k, 1800 + Math.random() * 3200, 0.025, 0.2, 2.5);
}

/** The saucer shooting off: its hum races upward and thins out to nothing. */
function zip(t) {
  for (const [f, gain, type] of [[330, 0.2, 'sine'], [496, 0.08, 'triangle']]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.setValueAtTime(f * 0.94, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(f * 7, t + 0.85);
    osc.connect(envelope(t, 0.12, 0.9, gain));
    osc.start(t);
    osc.stop(t + 0.95);
  }
  hiss(t + 0.2, 3200, 0.6, 0.1, 1.2);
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
  // Captures on the 3D board, when an asteroid and a UFO come for them (js/ufo.js).
  rockfall: (t) => whoosh(t, 0.45),
  rockfallQuick: (t) => whoosh(t, 0.27),
  saucer: (t) => saucer(t, 1),
  saucerQuick: (t) => saucer(t, 0.61),
  zip,
  boom: (t) => boom(t, 0.95),
  boomBig: (t) => boom(t, 1.35),
  // Captures by the sun (js/sunbeam.js).
  sunbeam: (t) => sunbeam(t, 1),
  sunbeamQuick: (t) => sunbeam(t, 0.67),
};

/** Names and labels for the "hear them" buttons in Settings. */
export const SOUND_LIST = [
  ['move', 'Move'], ['capture', 'Capture'], ['castle', 'Castle'], ['check', 'Check'], ['promote', 'Promotion'],
  ['mate', 'Checkmate'], ['solved', 'Puzzle solved'], ['wrong', 'Wrong move'], ['win', 'Win'], ['loss', 'Loss'], ['draw', 'Draw'], ['lowtime', 'Low on time'],
  ['sunbeam', 'Sun beam'], ['boom', 'Asteroid'], ['saucer', 'UFO'],
];

// How much to turn each sound up, so they are all about equally loud.
const LEVELS = {
  move: 7, capture: 4, castle: 2.8, check: 1.7, promote: 2.4, mate: 1.7,
  solved: 2, wrong: 2.6, win: 1.8, loss: 2.4, draw: 2.5, lowtime: 5,
  rockfall: 5, rockfallQuick: 5, saucer: 1.1, saucerQuick: 1.1, zip: 1.2, boom: 2.2, boomBig: 3,
  sunbeam: 2.2, sunbeamQuick: 2.2,
};

const playing = new Map();  // name -> the volume of the last time it played, so that it can be cut short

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
    playing.set(name, volume);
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

/** Cuts a sound short, if it is still playing. */
export function stop(name) {
  try {
    playing.get(name)?.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  } catch {
    // The audio it played in is gone.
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

/**
 * The sounds of a capture that gets a show, played as each part happens (see js/ufo.js and js/sunbeam.js).
 * A 'cut' is a show that ended early, or didn't start after all: then the move sounds as usual.
 * `show` is 'sun' for the sun's beam, and `delay` is how long the piece then takes to land, in ms.
 */
export function playUfo(enabled, event, { move, quick, big, show, delay = 0 }) {
  if (event === 'cut') {
    for (const name of ['rockfall', 'rockfallQuick', 'saucer', 'saucerQuick', 'sunbeam', 'sunbeamQuick']) stop(name);
    playMove(enabled, move);
  } else if (!enabled) {
    return;
  } else if (show === 'sun') {
    // The piece lands on an empty square: the knock of a move, not of a capture.
    if (event === 'start') play(quick ? 'sunbeamQuick' : 'sunbeam');
    else for (const name of soundsFor(move)) play(name === 'capture' ? 'move' : name, delay);
  } else if (event === 'start') {
    play(quick ? 'rockfallQuick' : 'rockfall');
    play(quick ? 'saucerQuick' : 'saucer');
  } else if (event === 'crash') {
    play(big ? 'boomBig' : 'boom');
  } else {
    // Set down gently: the knock of a move, not of a capture.
    for (const name of soundsFor(move)) play(name === 'capture' ? 'move' : name);
    play('zip', 100);
  }
}
