// Reading the coach's words aloud with the device's own voices. Nothing is sent
// anywhere: only voices that live on the device are used, where it says so.

const synth = globalThis.speechSynthesis;

export const supported = Boolean(synth && globalThis.SpeechSynthesisUtterance);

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

/** An English voice that lives on the device, or null. */
function pickVoice() {
  const lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US';
  const voices = synth.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('en') && v.localService);
  return voices.find((v) => v.default && v.lang === lang) || voices.find((v) => v.lang === lang) || voices[0] || null;
}

/** iPadOS only lets a page speak after a tap, so call this from the tap that will lead to speaking. */
export function prime() {
  if (!supported || synth.speaking) return;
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
  stopCurrent = () => { stopped = true; };
  await voicesReady();
  if (stopped) return;
  stopCurrent = null;
  const voice = pickVoice();
  if (!voice) return;
  await new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(toSpoken(text));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    // Some browsers never say that they have finished.
    const timer = setTimeout(done, 2500 + (text.length * 110) / rate);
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
  if (done || synth.speaking) synth.cancel();
  done?.();
}
