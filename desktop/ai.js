// The coach's AI connection. The player's own OpenAI key lives here, in the
// main process: it is saved encrypted on this computer and is only ever sent
// to OpenAI. The chess app's page never sees it. The page hands over a
// conversation, this file adds the key, and the answer goes back.

const { app, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// CHESS_AI_URL points at a stand-in server while testing.
const API = (process.env.CHESS_AI_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const DEFAULT_MODELS = ['gpt-5.4-mini', 'gpt-6-luna', 'gpt-5.6-luna', 'gpt-5.4-nano'];
const NOT_FOR_CHAT = /audio|realtime|transcribe|tts|whisper|image|embedding|moderation|search|codex|live/;
const LISTENER = 'gpt-4o-mini-transcribe';  // turns speech into text
const MAX_CLIP = 1_500_000;  // bytes of sound: 20 seconds is 640,000
const MAX_REQUEST = 300_000;  // characters of JSON: a coach question is a few thousand
const TIMEOUT_MS = 90_000;

const file = () => path.join(app.getPath('userData'), 'coach-ai.json');

let key = null;       // the key in use, never written to disk unencrypted
let model = '';
let models = [];      // what the key can use, once OpenAI has been asked
let kept = false;     // whether the key is saved for next time

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
    model = typeof saved.model === 'string' ? saved.model : '';
    if (saved.key && safeStorage.isEncryptionAvailable()) {
      key = safeStorage.decryptString(Buffer.from(saved.key, 'base64'));
      kept = true;
    }
  } catch {
    // Nothing saved yet, or it can't be read any more: start disconnected.
  }
}

function save() {
  kept = Boolean(key) && safeStorage.isEncryptionAvailable();
  const saved = { model };
  if (kept) saved.key = safeStorage.encryptString(key).toString('base64');
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(saved), { mode: 0o600 });
}

function problem(status, body) {
  const code = body?.error?.code || body?.error?.type || '';
  if (status === 401) return 'OpenAI did not accept that key. Check that it was copied in full.';
  if (code === 'insufficient_quota') return 'Your OpenAI account has no credit left. Add credit at platform.openai.com, under Billing.';
  if (status === 429) return 'OpenAI is getting too many requests right now. Try again in a moment.';
  if (status === 404 || code === 'model_not_found') return `OpenAI doesn’t offer the model “${model}” to this key. Pick another one in Settings.`;
  return body?.error?.message ? `OpenAI said: ${body.error.message}` : `OpenAI could not answer (error ${status}).`;
}

/** One call to OpenAI. Resolves to { ok: true, body } or { ok: false, error }. */
async function openai(pathname, withKey, body = null) {
  let res;
  try {
    res = await fetch(`${API}${pathname}`, {
      method: body ? 'POST' : 'GET',
      // A form (a sound clip) sets its own content type.
      headers: { authorization: `Bearer ${withKey}`, ...(typeof body === 'string' && { 'content-type': 'application/json' }) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, error: err.name === 'TimeoutError' ? 'OpenAI took too long to answer. Try again.' : 'Couldn’t reach OpenAI. Check the internet connection.' };
  }
  const answer = await res.json().catch(() => null);
  return res.ok && answer ? { ok: true, body: answer } : { ok: false, error: problem(res.status, answer) };
}

async function fetchModels(withKey) {
  const r = await openai('/models', withKey);
  if (!r.ok) return r;
  const ids = (r.body.data || []).map((m) => m.id).filter((id) => /^(gpt|o\d)/.test(id) && !NOT_FOR_CHAT.test(id)).sort();
  return { ok: true, models: ids };
}

const status = () => ({ connected: Boolean(key), kept, model, models: models.length ? models : model ? [model] : [] });

const HANDLERS = {
  async status() {
    if (key && !models.length) {
      const r = await fetchModels(key);
      if (r.ok) models = r.models;
    }
    return status();
  },

  /** Checks the key with OpenAI before keeping it. */
  async connect(newKey) {
    if (typeof newKey !== 'string' || !(newKey = newKey.trim()) || newKey.length > 400) return { ok: false, error: 'Paste your OpenAI API key first.' };
    const r = await fetchModels(newKey);
    if (!r.ok) return r;
    key = newKey;
    models = r.models;
    if (!models.includes(model)) model = DEFAULT_MODELS.find((m) => models.includes(m)) || models[0] || DEFAULT_MODELS[0];
    save();
    return { ok: true, ...status() };
  },

  setModel(next) {
    if (typeof next !== 'string' || !/^[\w.:-]{1,80}$/.test(next)) return { ok: false, error: 'That isn’t a model name.' };
    model = next;
    save();
    return { ok: true, ...status() };
  },

  disconnect() {
    key = null;
    models = [];
    fs.rmSync(file(), { force: true });
    kept = false;
    return { ok: true, ...status() };
  },

  /** request: { messages, tools?, tool_choice?, parallel_tool_calls? } in OpenAI's chat format. Resolves to { ok, message, usage } or { ok: false, error }. */
  async chat(request) {
    if (!key) return { ok: false, error: 'No AI is connected. Connect one in Settings.' };
    if (!request || !Array.isArray(request.messages)) return { ok: false, error: 'That request can’t be sent.' };
    const body = { model, messages: request.messages };
    if (Array.isArray(request.tools)) body.tools = request.tools;
    if (request.tool_choice !== undefined) body.tool_choice = request.tool_choice;
    if (typeof request.parallel_tool_calls === 'boolean') body.parallel_tool_calls = request.parallel_tool_calls;
    const json = JSON.stringify(body);
    if (json.length > MAX_REQUEST) return { ok: false, error: 'That question is too long to send.' };
    const r = await openai('/chat/completions', key, json);
    if (!r.ok) return r;
    const message = r.body.choices?.[0]?.message;
    return message ? { ok: true, message, usage: r.body.usage || null } : { ok: false, error: 'OpenAI sent back an empty answer.' };
  },

  /** A short WAV clip of someone talking -> { ok, text }. */
  async transcribe(clip) {
    if (!key) return { ok: false, error: 'No AI is connected. Connect one in Settings.' };
    if (!(clip instanceof ArrayBuffer || ArrayBuffer.isView(clip)) || !clip.byteLength || clip.byteLength > MAX_CLIP) return { ok: false, error: 'That clip can’t be sent.' };
    const form = new FormData();
    form.append('file', new Blob([clip], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', LISTENER);
    form.append('language', 'en');
    form.append('prompt', 'A chess lesson. Moves are said like: knight f3, e4, bishop takes c6, castle, queen d1.');
    const r = await openai('/audio/transcriptions', key, form);
    return r.ok ? { ok: true, text: String(r.body.text ?? '') } : r;
  },
};

/** Sets up the "ai:*" calls. Only pages for which isAppPage(url) is true may use them. */
function start(isAppPage) {
  load();
  for (const [name, handler] of Object.entries(HANDLERS)) {
    ipcMain.handle(`ai:${name}`, (event, arg) => {
      if (!isAppPage(event.senderFrame?.url || '')) return { ok: false, error: 'Not allowed from this page.' };
      return handler(arg);
    });
  }
}

module.exports = { start };
