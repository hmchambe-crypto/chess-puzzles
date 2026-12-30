// Turns a sentence into speech with the Kokoro voice model ("Heart"), on this
// computer. Runs in a process of its own (see voice.js), so a long sentence
// never freezes the window.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toSounds } = require('./voice-words');

const SAMPLE_RATE = 24000;
const MAX_SOUNDS = 500;   // the model reads at most 510 at once
const STYLE = 256;        // numbers per row of the voice; one row for each length of sentence

let ort = null;
let session = null;
let voice = null;
let tokens = null;

async function load(model) {
  ort ??= require('onnxruntime-node');
  tokens ??= JSON.parse(fs.readFileSync(path.join(__dirname, 'voice', 'tokens.json'), 'utf8'));
  if (!voice) {
    const file = fs.readFileSync(path.join(__dirname, 'voice', 'heart.bin'));
    voice = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  }
  // Leaves cores for the chess engine, which is often thinking at the same moment.
  session ??= await ort.InferenceSession.create(model, { executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))) });
}

/** Cuts a sentence that is too long for the model, at a comma or a space. */
function pieces(sounds) {
  const out = [];
  let rest = sounds;
  while (rest.length > MAX_SOUNDS) {
    const part = rest.slice(0, MAX_SOUNDS);
    const at = Math.max(part.lastIndexOf(', '), part.lastIndexOf('. ')) + 1 || part.lastIndexOf(' ') || MAX_SOUNDS;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Speech for a text as { audio: Float32Array, rate }. */
async function speak(text, speed = 1) {
  const parts = [];
  for (const sounds of pieces(toSounds(text))) {
    const ids = [...sounds].map((c) => tokens[c]).filter((id) => id !== undefined);
    if (!ids.length) continue;
    const { audio } = await session.run({
      tokens: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
      style: new ort.Tensor('float32', voice.slice(ids.length * STYLE, (ids.length + 1) * STYLE), [1, STYLE]),
      speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    });
    parts.push(audio.data);
  }
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { audio.set(p, at); at += p.length; }
  return { audio, rate: SAMPLE_RATE };
}

module.exports = { load, speak };

// Started by voice.js: one request at a time, answered by its number.
if (process.parentPort) {
  let queue = Promise.resolve();
  process.parentPort.on('message', ({ data }) => {
    queue = queue.then(async () => {
      try {
        await load(data.model);
        process.parentPort.postMessage({ id: data.id, result: data.text ? await speak(data.text, data.speed) : null });
      } catch (err) {
        process.parentPort.postMessage({ id: data.id, error: String(err?.message || err) });
      }
    });
  });
}
