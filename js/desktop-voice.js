// The coach's natural voice in the desktop app: the Kokoro voice "Heart", made on
// the computer itself (desktop/voice.js). It is downloaded once, from Settings.
// Without it, or if it fails, js/speech.js uses the computer's own voice.

const bridge = globalThis.desktop?.voice ?? null;
const OFF = 'natural-voice-off';  // the player has it but wants the computer's voice
const GAP = 0.16;                 // seconds of quiet between sentences

/** Whether this is a desktop app that can have the natural voice (0.6.0 and later). */
export const available = Boolean(bridge);

let ready = false;
let ctx = null;

const wanted = () => localStorage.getItem(OFF) === null;

/** Whether the coach should speak with the natural voice right now. */
export const on = () => ready && wanted();

/** Sentences, so the first one can play while the next is still being made. */
export function sentences(text) {
  return text.split(/(?<=[.!?…][”"’)]?)\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Call from a tap that will lead to speaking: gets the voice ready ahead of the first sentence. */
export function prime() {
  ctx ||= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  bridge.warm().catch((err) => console.warn('voice:', err));
}

/**
 * Reads a text. Resolves when it is done or stopped, with whatever it could not read ('' when all went well).
 * onStop gets a function that silences it at once.
 */
export async function say(text, { rate = 1, stopped = () => false, onStop = () => {} } = {}) {
  const parts = sentences(text);
  const playing = new Set();
  let release = () => {};
  const halt = new Promise((resolve) => { release = resolve; });
  onStop(() => {
    for (const node of playing) node.stop();
    release();
  });
  let until = 0;
  let last = Promise.resolve();
  // Each sentence starts playing as soon as it is made, while the next one is being made.
  for (const [i, part] of parts.entries()) {
    let made;
    try {
      ctx ||= new AudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      made = await Promise.race([bridge.speak(part, rate), halt]);
    } catch (err) {
      console.warn('voice:', err);
      await Promise.race([last, halt]);
      return stopped() ? '' : parts.slice(i).join(' ');
    }
    if (stopped() || !made) return '';
    if (!made.audio.length) continue;
    const buffer = ctx.createBuffer(1, made.audio.length, made.rate);
    buffer.copyToChannel(made.audio, 0);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + 0.02, until);
    until = at + buffer.duration + GAP;
    playing.add(node);
    last = new Promise((resolve) => { node.onended = () => { playing.delete(node); resolve(); }; });
    node.start(at);
  }
  await Promise.race([last, halt]);
  return '';
}

// ---------- Settings ----------

const $ = (id) => document.getElementById(id);
const mb = (n) => Math.round(n / 1e6);

/** Draws the "Coach voice" part of Settings, and finds out whether the voice is already here. */
export async function bindSettings() {
  if (!available) return;
  const show = (s) => {
    ready = s.ready;
    $('voice-get').hidden = s.ready || s.downloading;
    $('voice-get').textContent = `Download the natural voice (${mb(s.total)} MB)`;
    $('voice-cancel').hidden = !s.downloading;
    $('voice-have').hidden = !s.ready;
    $('voice-status').textContent = s.error || (s.downloading ? `Downloading: ${mb(s.got)} of ${mb(s.total)} MB. You can keep playing.`
      : s.ready ? '' : 'The coach is using this computer’s own voice.');
  };
  $('voice-settings').hidden = false;
  $('voice-on').checked = wanted();
  $('voice-on').addEventListener('change', () => {
    if ($('voice-on').checked) localStorage.removeItem(OFF);
    else localStorage.setItem(OFF, '1');
  });
  $('voice-get').addEventListener('click', async () => {
    show({ ...(await bridge.status()), downloading: true });
    show(await bridge.download());
  });
  $('voice-cancel').addEventListener('click', () => bridge.cancel());
  $('voice-remove').addEventListener('click', async () => show(await bridge.remove()));
  $('voice-try').addEventListener('click', async () => {
    $('voice-try').disabled = true;
    const left = await say('Knight to f3. That attacks the queen, and your king is ready to castle.', { rate: 0.95 });
    $('voice-try').disabled = false;
    $('voice-status').textContent = left ? 'The natural voice didn’t start, so the coach will use this computer’s own voice.' : '';
  });
  bridge.onProgress(show);
  show(await bridge.status());
}
