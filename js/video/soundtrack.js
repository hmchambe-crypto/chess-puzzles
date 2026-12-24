// The sound of a highlight video: the app's own move sounds over a dark, simple
// beat, all made in code. The beat stops when the game freezes, and comes back
// with the move that breaks the silence.

import { schedule } from '../sound.js';

const RATE = 48000;
const BEAT = 0.5;      // seconds: 120 beats a minute
const START = 0.25;    // moves land a quarter second into their half-second slot, so the beat starts there too

// A minor, F, D minor, E: two bars each.
const CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [38, 57, 62, 65], [40, 56, 59, 64]];
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

/** Renders the whole soundtrack. Resolves with an AudioBuffer. */
export async function renderSoundtrack(plan) {
  const ctx = new OfflineAudioContext(2, Math.ceil(plan.duration * RATE), RATE);
  const music = ctx.createGain();
  music.gain.value = 0.5;
  music.connect(ctx.destination);
  const noise = ctx.createBuffer(1, RATE * 2, RATE);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const env = (t, attack, length, gain, to = music) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    g.connect(to);
    return g;
  };
  const tone = (t, freq, length, gain, { type = 'sine', to = freq, attack = 0.005, cutoff = 0 } = {}) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + length * 0.6);
    let out = env(t, attack, length, gain);
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      f.connect(out);
      out = f;
    }
    o.connect(out);
    o.start(t);
    o.stop(t + length + 0.05);
  };
  const hiss = (t, length, gain, from, to, attack = 0.002, type = 'highpass') => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + length);
    s.connect(f).connect(env(t, attack, length, gain));
    s.start(t);
    s.stop(t + length + 0.05);
  };
  const kick = (t, gain = 0.9) => tone(t, 150, 0.32, gain, { to: 42, attack: 0.002 });

  const end = plan.beats[plan.beats.length - 1].t0;
  const mate = plan.beats.find((b) => b.kind === 'mate');
  const stop = mate ? mate.t0 : end;
  const frozen = (t) => plan.freezes.some((f) => t >= f.t0 - 0.01 && t < f.slam - 0.01);
  const drive = plan.beats[0].t1;

  // Chords, all the way through.
  for (let bar = 0, t = START; t < plan.duration - 1; bar++, t += BEAT * 8) {
    const chord = CHORDS[bar % CHORDS.length];
    const length = Math.min(BEAT * 8 + 0.6, plan.duration - t - 0.05);
    for (const n of chord.slice(1)) {
      tone(t, hz(n), length, 0.05, { type: 'sawtooth', attack: 0.5, cutoff: 700 });
      tone(t, hz(n) * 1.004, length, 0.05, { type: 'sawtooth', attack: 0.5, cutoff: 700 });
    }
  }
  // The beat: kick, bass and hats, whenever the game isn't frozen.
  for (let i = 0, t = START; t < stop - 0.01; i++, t = START + i * BEAT / 2) {
    if (frozen(t)) continue;
    const chord = CHORDS[Math.floor(i / 16) % CHORDS.length];
    const loud = t >= drive ? 1 : 0.45;
    if (i % 2 === 0 && t >= drive) kick(t);
    tone(t, hz(chord[0]), 0.22, (i % 2 ? 0.34 : 0.2) * loud, { type: 'sawtooth', cutoff: 320 });
    if (t >= drive) hiss(t, i % 2 ? 0.09 : 0.03, i % 2 ? 0.16 : 0.07, 7000, 9000);
    if (t >= drive && i % 8 === 4) hiss(t, 0.18, 0.28, 1800, 1200, 0.002, 'bandpass');
    // A little tune on top.
    if (t >= drive && [0, 3, 6, 10, 12].includes(i % 16)) tone(t, hz(chord[1 + (i % 3)] + 12), 0.45, 0.09, { type: 'triangle' });
  }
  // Freezes: a heartbeat, a rising rush of air, then the hit.
  for (const f of plan.freezes) {
    for (let t = f.t0 + 0.25; t < f.slam - 0.8; t += 1) {
      kick(t, 0.5);
      kick(t + 0.22, 0.32);
    }
    const rise = Math.min(1.4, f.slam - f.t0 - 0.1);
    hiss(f.slam - rise, rise, 0.4, 300, 6000, rise * 0.93, 'bandpass');
    tone(f.slam, 110, 1.3, 1, { to: 30, attack: 0.002 });
    hiss(f.slam, 0.7, 0.5, 2600, 200, 0.002, 'lowpass');
    tone(f.slam, hz(33), 1.8, 0.3, { type: 'sawtooth', cutoff: 420 });
  }
  // Last chord.
  for (const n of [33, 45, 57, 60, 64, 69]) tone(end + START, hz(n), plan.duration - end - START - 0.05, 0.12, { type: 'sawtooth', attack: 0.02, cutoff: 1100 });

  schedule(ctx, plan.cues);
  return master(await ctx.startRendering());
}

/** Makes the mix louder, rounding off the peaks instead of cutting them. */
function master(buffer) {
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 1.7) * 0.92;
  }
  return buffer;
}
