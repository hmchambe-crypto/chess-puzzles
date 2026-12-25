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

/** Reads a sentence. Resolves when it's done, stopped, or could not be read. */
export function say(text, { rate = 0.95 } = {}) {
  if (!supported) return Promise.resolve();
  stop();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(toSpoken(text));
    u.lang = 'en-US';
    const voice = pickVoice();
    if (voice) { u.voice = voice; u.lang = voice.lang; }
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

export function stop() {
  if (!supported) return;
  const done = stopCurrent;
  stopCurrent = null;
  if (done || synth.speaking) synth.cancel();
  done?.();
}
