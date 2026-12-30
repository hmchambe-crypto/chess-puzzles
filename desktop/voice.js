// The coach's natural voice. The voice model (177 MB) is downloaded once, when
// the player asks for it, and kept with the app's own data. Speech is made on
// this computer: no account, no key, and nothing the coach says is sent anywhere.

const { app, ipcMain, utilityProcess } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MODEL = {
  // Kokoro 82M v1.0 (Apache-2.0) at half precision, as published by the kokoro-onnx project.
  // CHESS_VOICE_URL points at another copy while testing.
  url: process.env.CHESS_VOICE_URL || 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.fp16.onnx',
  size: 177464787,
  sha256: 'c1610a859f3bdea01107e73e50100685af38fff88f5cd8e5c56df109ec880204',
};
const MAX_TEXT = 2000;            // characters: a coach comment is a few hundred
const SPEAK_MS = 30_000;          // longer than this and something is wrong
const IDLE_MS = 10 * 60 * 1000;   // the model takes about half a gigabyte of memory, so it is let go when unused

const file = () => path.join(app.getPath('userData'), 'voice', 'kokoro-v1.0.fp16.onnx');

let download = null;   // { got, stop } while the model is on its way
let engine = null;
let idle = null;
let nextId = 1;
const waiting = new Map();

function ready() {
  try {
    return fs.statSync(file()).size === MODEL.size;
  } catch {
    return false;
  }
}

const status = (error = '') => ({ ready: ready(), downloading: Boolean(download), got: download?.got ?? 0, total: MODEL.size, error });

function reason(err) {
  if (err.name === 'AbortError') return '';
  if (err.code === 'ENOSPC') return 'There isn’t enough free space on this computer for the voice.';
  if (err.message === 'damaged') return 'The download arrived damaged. Try again.';
  return 'The voice couldn’t be downloaded. Check the connection and try again.';
}

/** Fetches the model. It only gets its real name once every byte has been checked. */
async function fetchModel(onProgress) {
  const part = `${file()}.part`;
  const stop = new AbortController();
  download = { got: 0, stop };
  let out = null;
  try {
    await fs.promises.mkdir(path.dirname(part), { recursive: true });
    const res = await fetch(MODEL.url, { signal: stop.signal });
    if (!res.ok) throw new Error(`status ${res.status}`);
    out = await fs.promises.open(part, 'w');
    const hash = crypto.createHash('sha256');
    let told = 0;
    for await (const chunk of res.body) {
      hash.update(chunk);
      await out.writeFile(chunk);
      download.got += chunk.length;
      if (download.got > MODEL.size) throw new Error('damaged');
      if (Date.now() - told > 200) { told = Date.now(); onProgress(status()); }
    }
    await out.close();
    out = null;
    if (hash.digest('hex') !== MODEL.sha256) throw new Error('damaged');
    await fs.promises.rename(part, file());
    download = null;
    return status();
  } catch (err) {
    if (err.name !== 'AbortError') console.error('voice download:', err);
    await out?.close().catch(() => {});
    await fs.promises.rm(part, { force: true }).catch(() => {});
    download = null;
    return status(reason(err));
  }
}

function rest() {
  clearTimeout(idle);
  engine?.kill();
  engine = null;
}

function ask(message) {
  if (!engine) {
    const mine = utilityProcess.fork(path.join(__dirname, 'voice-engine.js'), [], { serviceName: 'Coach voice' });
    engine = mine;
    mine.on('message', ({ id, result, error }) => {
      const job = waiting.get(id);
      if (!job) return;
      waiting.delete(id);
      clearTimeout(job.timer);
      if (error) job.reject(new Error(error));
      else job.resolve(result);
    });
    mine.on('exit', () => {
      if (engine === mine) engine = null;
      for (const [id, job] of waiting) {
        if (job.engine !== mine) continue;
        waiting.delete(id);
        clearTimeout(job.timer);
        job.reject(new Error('The voice stopped.'));
      }
    });
  }
  clearTimeout(idle);
  idle = setTimeout(rest, IDLE_MS);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    // Ending the process rejects everything still waiting (see 'exit').
    waiting.set(id, { resolve, reject, engine, timer: setTimeout(rest, SPEAK_MS) });
    engine.postMessage({ ...message, id, model: file() });
  });
}

/** Lets the chess app's page, and only that page, use the voice. */
function start(inApp) {
  const handle = (name, fn) => ipcMain.handle(`voice:${name}`, (event, ...args) => {
    if (!inApp(event.senderFrame?.url ?? '')) throw new Error('Not allowed.');
    return fn(event, ...args);
  });
  handle('status', () => status());
  handle('download', (event) => {
    if (ready() || download) return status();
    return fetchModel((s) => { if (!event.sender.isDestroyed()) event.sender.send('voice:progress', s); });
  });
  handle('cancel', () => { download?.stop.abort(); });
  handle('remove', async () => {
    rest();
    await fs.promises.rm(file(), { force: true });
    return status();
  });
  /** Loads the model ahead of the first sentence. */
  handle('warm', async () => { if (ready()) await ask({}); });
  handle('speak', (_event, text, speed) => {
    if (typeof text !== 'string' || !text || text.length > MAX_TEXT) throw new Error('Nothing to read.');
    if (!ready()) throw new Error('The voice is not downloaded.');
    return ask({ text, speed: Math.min(1.5, Math.max(0.6, Number(speed) || 1)) });
  });
  app.on('will-quit', rest);
}

module.exports = { start, MODEL };
