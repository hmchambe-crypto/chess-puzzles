// Reading the coach's words aloud with the device's own voices. Nothing is sent
// anywhere: only voices that live on the device are used, where it says so.
// The desktop app can also have the natural voice (js/desktop-voice.js). The
// device's voice then steps in whenever the natural one can't speak.

import * as natural from './desktop-voice.js';

const synth = globalThis.speechSynthesis;

const device = Boolean(synth && globalThis.SpeechSynthesisUtterance);

export const supported = device || natural.available;

let stopCurrent = null;

/** Squares are read letter by letter: "e4" would otherwise come out as a word or a number. */
export function toSpoken(text) {
  return text
    .replace(/\b([a-h])([1-8])\b/g, (_, f, r) => `${f.toUpperCase()} ${r}`)
    .replace(/[“”★✓]/g, '');
}

/** Some browsers only have their list of voices ready a moment after the page opens. */
async function voicesReady() {
  if (synth.getVoices().length) return;
  await new Promise((resolve) => {
    const timer = setTimeout(finish, 1000);
    function finish() {
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', finish);
      resolve();
    }
    synth.addEventListener?.('voiceschanged', finish);
  });
}

/**
 * The coach is meant to sound like a calm, warm ship's computer. A page cannot change how a
 * voice sounds beyond its speed and pitch, so the character comes from which voice is chosen:
 * the smoothest American woman's voice on the device. Best first; names as iPadOS, macOS,
 * Windows and Android give them.
 */
const CALM_VOICES = ['ava', 'zoe', 'allison', 'samantha', 'joelle', 'susan', 'nicky', 'aria', 'jenny', 'michelle', 'zira', 'female'];

/** Lower is better. */
function rank(voice, lang) {
  const name = voice.name.toLowerCase();
  const named = CALM_VOICES.findIndex((n) => new RegExp(`\\b${n}\\b`).test(name));
  // The downloaded versions sound more natural. Safari on iPad and Mac never lists them
  // (webkit.org/b/290497), so this only helps in other browsers.
  const quality = /premium|natural/.test(name) ? 0 : /enhanced/.test(name) ? 1 : 2;
  const tag = voice.lang.replace('_', '-');
  const accent = tag === 'en-US' ? 0 : tag === lang ? 1 : 2;
  // Novelty voices ("Bells", "Zarvox"...) are not on the list and come last.
  return [named < 0 ? 1 : 0, accent, quality, named < 0 ? CALM_VOICES.length : named, voice.default ? 0 : 1];
}

/** An English voice that lives on the device, or null. */
export function pickVoice(voices = synth.getVoices(), language = navigator.language) {
  const lang = language?.startsWith('en') ? language : 'en-US';
  const local = voices.filter((v) => v.lang.replace('_', '-').startsWith('en') && v.localService);
  if (!local.some((v) => rank(v, lang)[0] === 0)) {
    // None of the known voices: what the device itself would pick, as before.
    return local.find((v) => v.default && v.lang === lang) || local.find((v) => v.lang === lang) || local[0] || null;
  }
  const order = (v) => rank(v, lang);
  return local.reduce((best, v) => {
    const [x, y] = [order(v), order(best)];
    const i = x.findIndex((n, k) => n !== y[k]);
    return i >= 0 && x[i] < y[i] ? v : best;
  });
}

/** iPadOS only lets a page speak after a tap, so call this from the tap that will lead to speaking. */
export function prime() {
  if (natural.on()) natural.prime();
  if (!device || synth.speaking) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  synth.speak(u);
}

/**
 * Reads a sentence. Resolves when it's done, stopped, or could not be read.
 * Stays silent when the device has no voice of its own: the browser's fallback voice could be an online one.
 */
export async function say(text, { rate = 0.95 } = {}) {
  if (!supported) return;
  stop();
  let stopped = false;
  let hush = null;
  const mine = () => { stopped = true; hush?.(); };
  stopCurrent = mine;
  let left = text;
  if (natural.on()) {
    // Answers with what it could not read: nothing, unless something went wrong.
    left = await natural.say(text, { rate, stopped: () => stopped, onStop: (fn) => { hush = fn; } });
  }
  if (!stopped && left && device) await voicesReady();
  if (stopCurrent === mine) stopCurrent = null;
  if (stopped || !left || !device) return;
  const voice = pickVoice();
  if (!voice) return;
  await new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(toSpoken(left));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    // A touch lower than the voice's own pitch: calmer, and a little more like a machine.
    u.pitch = 0.92;
    // Some browsers never say that they have finished.
    const timer = setTimeout(done, 2500 + (left.length * 110) / rate);
    function done() {
      clearTimeout(timer);
      if (stopCurrent === done) stopCurrent = null;
      resolve();
    }
    stopCurrent = done;
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  });
}

/** Whether something is being read aloud right now. */
export const speaking = () => Boolean(stopCurrent) || Boolean(synth?.speaking);

export function stop() {
  if (!supported) return;
  const done = stopCurrent;
  stopCurrent = null;
  if (device && (done || synth.speaking)) synth.cancel();
  done?.();
}
