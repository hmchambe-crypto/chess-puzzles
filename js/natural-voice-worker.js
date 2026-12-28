// The natural voice's engine room: runs the Supertonic voice model off the main thread,
// so the board never stutters while a sentence is being made. Everything stays on the device.
// The steps follow Supertone's own browser example (MIT): text -> length -> text features ->
// a few clean-up passes over noise -> sound.

import * as ort from './vendor/ort/ort.wasm.min.mjs';

// Where the model's files are, unless the page says otherwise.
const HOME = new URL('../voice/supertonic/', import.meta.url).href;
const CACHE = 'natural-voice-v1';
const FILES = ['duration_predictor.onnx', 'text_encoder.onnx', 'vector_estimator.onnx', 'vocoder.onnx', 'unicode_indexer.bin', 'voice-f1.bin'];
// Sizes for the progress bar, in bytes.
const SIZES = [1521526, 27431318, 40686657, 25977132, 262144, 51712];
const RUNTIME = 14848852;

export const SAMPLE_RATE = 44100;
const CHUNK = 512 * 6;   // samples of sound per step of the model
const DEPTH = 24 * 6;    // numbers per step
const STYLE = [50, 256];
const PACE = [8, 16];

ort.env.wasm.wasmPaths = new URL('./vendor/ort/', import.meta.url).href;
// More than one thread needs a page that is "cross-origin isolated"; the app's host does not offer that.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

let ready = null;
let parts = null;

/** A file from the saved copy, or from the network (and then saved). Reports bytes as they arrive. */
async function file(name, dir, onBytes) {
  const url = new URL(name, dir).href;
  const cache = await caches.open(CACHE).catch(() => null);
  const saved = await cache?.match(url);
  if (saved) {
    const buf = await saved.arrayBuffer();
    onBytes(buf.byteLength, true);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onBytes(value.length, false);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.length; }
  // Saving can fail when the device is short of space: the voice still works, it just downloads again next time.
  await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return buf.buffer;
}

async function load(report, dir = HOME) {
  const total = SIZES.reduce((a, b) => a + b, 0);
  let got = 0;
  let fromNetwork = false;
  const buffers = [];
  for (const name of FILES) {
    buffers.push(await file(name, dir, (n, saved) => {
      got += n;
      fromNetwork ||= !saved;
      report({ stage: 'download', got, total, fromNetwork });
    }));
  }
  report({ stage: 'start', got: total, total, fromNetwork });
  const sessions = [];
  for (const buf of buffers.slice(0, 4)) {
    sessions.push(await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
  }
  const voice = new Float32Array(buffers[5]);
  const ttl = STYLE[0] * STYLE[1];
  parts = {
    length: sessions[0], text: sessions[1], clean: sessions[2], sound: sessions[3],
    letters: new Int32Array(buffers[4]),
    style: new ort.Tensor('float32', voice.slice(0, ttl), [1, ...STYLE]),
    pace: new ort.Tensor('float32', voice.slice(ttl), [1, ...PACE]),
  };
  return { threads: ort.env.wasm.numThreads, fromNetwork, bytes: total + RUNTIME };
}

/** The model reads plain characters and wants to be told the language. */
function tidy(text) {
  let t = text.normalize('NFKD')
    .replace(/[\u2013\u2011\u2014]/g, '-').replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019\u00B4`]/g, "'")
    .replace(/[_[\]|/#\u2192\u2190]/g, ' ').replace(/@/g, ' at ')
    .replace(/ ([,.!?;:'])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}\u2026]$/.test(t)) t += '.';
  return `<en>${t}</en>`;
}

function noise(n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
  }
  return out;
}

/** One sentence (or a few short ones) to sound. */
async function speak(text, { steps = 8, speed = 1 } = {}) {
  const chars = [...tidy(text)];
  const n = chars.length;
  const ids = new BigInt64Array(n);
  chars.forEach((c, i) => {
    const code = c.codePointAt(0);
    ids[i] = BigInt(code < parts.letters.length ? parts.letters[code] : -1);
  });
  const textIds = new ort.Tensor('int64', ids, [1, n]);
  const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n]);

  const { duration } = await parts.length.run({ text_ids: textIds, style_dp: parts.pace, text_mask: textMask });
  const samples = Math.floor((duration.data[0] / speed) * SAMPLE_RATE);
  const frames = Math.max(1, Math.ceil(samples / CHUNK));

  const { text_emb: textEmb } = await parts.text.run({ text_ids: textIds, style_ttl: parts.style, text_mask: textMask });
  const mask = new ort.Tensor('float32', new Float32Array(frames).fill(1), [1, 1, frames]);
  const total = new ort.Tensor('float32', Float32Array.of(steps), [1]);
  let latent = new ort.Tensor('float32', noise(DEPTH * frames), [1, DEPTH, frames]);
  for (let step = 0; step < steps; step++) {
    const out = await parts.clean.run({
      noisy_latent: latent, text_emb: textEmb, style_ttl: parts.style, latent_mask: mask, text_mask: textMask,
      current_step: new ort.Tensor('float32', Float32Array.of(step), [1]), total_step: total,
    });
    latent = out.denoised_latent;
  }
  const { wav_tts: wav } = await parts.sound.run({ latent });
  return Float32Array.from(wav.data.subarray(0, Math.min(samples, wav.data.length)));
}

// One job at a time: the model cannot run two sentences at once.
let queue = Promise.resolve();

self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') {
        ready ||= load((progress) => self.postMessage({ id: data.id, progress }), data.from);
        self.postMessage({ id: data.id, result: await ready });
      } else if (data.type === 'speak') {
        if (!parts) throw new Error('The voice is not loaded yet.');
        const started = performance.now();
        const audio = await speak(data.text, data.options);
        self.postMessage({ id: data.id, result: { audio, ms: performance.now() - started } }, [audio.buffer]);
      } else if (data.type === 'forget') {
        await caches.delete(CACHE);
        self.postMessage({ id: data.id, result: true });
      }
    } catch (err) {
      if (data.type === 'load') ready = null;
      self.postMessage({ id: data.id, error: String(err?.message || err) });
    }
  });
};
