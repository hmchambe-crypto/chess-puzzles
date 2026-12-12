// Tiny synthesized move sounds (no audio files needed, works offline).
let ctx = null;
let unlocked = false;
// Browsers only allow audio after the user has touched the page.
addEventListener('pointerdown', () => (unlocked = true), { once: true, capture: true });

function tone(freq, duration, gain) {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + duration);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration);
}

export function playMove(enabled, move) {
  if (!enabled || !move || !unlocked) return;
  try {
    if (move.captured) tone(220, 0.12, 0.25);
    else tone(330, 0.08, 0.18);
  } catch {
    // Audio not available.
  }
}
