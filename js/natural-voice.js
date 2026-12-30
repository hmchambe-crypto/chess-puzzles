// A natural-sounding voice that runs on the device: the Supertonic voice model (about 110 MB,
// downloaded once and kept), run in a worker. No account, no key, and nothing leaves the device.
// Used by the voice test page for now; the coach still speaks through js/speech.js.

export const SAMPLE_RATE = 44100;
/** How much has to be downloaded the first time, in megabytes. */
export const DOWNLOAD_MB = 111;

export const supported = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof caches !== 'undefined';

let worker = null;
let nextId = 1;
const waiting = new Map();

function ask(message, onProgress) {
  worker ||= start();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...message, id });
  });
}

function start() {
  const w = new Worker(new URL('./natural-voice-worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    if (!job) return;
    if (data.progress) return job.onProgress?.(data.progress);
    waiting.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  w.onerror = (event) => {
    for (const job of waiting.values()) job.reject(new Error(event.message || 'The voice could not start.'));
    waiting.clear();
    worker = null;
  };
  return w;
}

/**
 * Downloads the voice (the first time) and gets it ready. `onProgress` gets { stage, got, total, fromNetwork }.
 * `from` is the folder that holds the model's files, when they are not in voice/supertonic/ on this site.
 * Resolves with { threads, fromNetwork, bytes }.
 */
export async function load(onProgress, from) {
  // Asks the browser not to clear the saved voice when it tidies up. It may say no; then the voice downloads again some day.
  navigator.storage?.persist?.().catch(() => {});
  return ask({ type: 'load', from }, onProgress);
}

/** Sentences, so the first one can start playing while the rest are still being made. */
export function sentences(text) {
  return text.split(/(?<=[.!?])\s+(?=[A-Z"'(])/).map((s) => s.trim()).filter(Boolean);
}

/** Turns text into sound. Resolves with { audio: Float32Array at SAMPLE_RATE, ms: how long it took }. */
export function synthesize(text, options) {
  return ask({ type: 'speak', text, options });
}

/** Deletes the saved voice from the device. */
export function forget() {
  return ask({ type: 'forget' });
}
