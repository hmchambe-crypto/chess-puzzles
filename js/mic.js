// The open mic of the desktop app: listens all the time, notices when someone
// starts and stops talking, and hands over each thing they said as a short
// sound clip (a WAV file) to be turned into text. Silence is never handed over.

const RATE = 16000;            // samples a second: plenty for speech, and small to send
const CHUNK = 480;             // 30 ms
const PRE_ROLL = 10;           // chunks kept from before the voice was noticed, so the first sound isn't cut off
const START_AFTER = 3;         // loud chunks in a row that count as talking
const END_AFTER = 27;          // quiet chunks in a row that end it (about 0.8 s)
const MIN_VOICED = 10;         // loud chunks a clip needs (0.3 s): shorter is a click or a cough
const MAX_CHUNKS = 20 * RATE / CHUNK;  // 20 s
const QUIET = 0.012;           // loudness below this is never a voice
const OVER_NOISE = 3;          // a voice is this many times louder than the room

function loudness(chunk) {
  let sum = 0;
  for (const v of chunk) sum += v * v;
  return Math.sqrt(sum / chunk.length);
}

/** Float samples -> a 16-bit mono WAV file. */
function wav(chunks) {
  const n = chunks.length * CHUNK;
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, n * 2, true);
  let at = 44;
  for (const chunk of chunks) {
    for (const v of chunk) {
      view.setInt16(at, Math.max(-1, Math.min(1, v)) * 0x7fff, true);
      at += 2;
    }
  }
  return view.buffer;
}

export class OpenMic {
  /**
   * onSpeech(wav: ArrayBuffer)  something was said
   * onTalking(on: boolean)      someone started or stopped talking
   * blocked()                   true while nothing should be heard (the coach is talking, an answer is on its way)
   */
  constructor({ onSpeech, onTalking = () => {}, blocked = () => false }) {
    Object.assign(this, { onSpeech, onTalking, blocked });
    this.on = false;
  }

  /** Asks for the microphone and starts listening. Rejects with a message that can be shown. */
  async start() {
    if (this.on) return;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      throw new Error(err.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone is blocked. Allow it for Chess Puzzles in your computer’s privacy settings, then try again.');
    }
    this.audio = new AudioContext({ sampleRate: RATE });
    await this.audio.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
    const tap = new AudioWorkletNode(this.audio, 'mic-tap');
    this.audio.createMediaStreamSource(this.stream).connect(tap);
    this.rest = new Float32Array(0);
    this.reset();
    this.noise = QUIET / OVER_NOISE;
    tap.port.onmessage = (e) => this.take(e.data);
    this.on = true;
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    for (const t of this.stream.getTracks()) t.stop();
    this.audio.close();
    if (this.talking) this.onTalking(false);
  }

  reset() {
    this.before = [];      // the last quiet chunks
    this.clip = null;      // the chunks of what is being said, once someone talks
    this.loud = 0;
    this.quiet = 0;
    this.voiced = 0;
    this.talking = false;
  }

  /** Cuts the incoming sound into chunks of one size. */
  take(samples) {
    const all = new Float32Array(this.rest.length + samples.length);
    all.set(this.rest);
    all.set(samples, this.rest.length);
    let at = 0;
    for (; at + CHUNK <= all.length; at += CHUNK) this.hear(all.subarray(at, at + CHUNK));
    this.rest = all.slice(at);
  }

  hear(chunk) {
    if (!this.on) return;
    if (this.blocked()) {
      if (this.talking) this.onTalking(false);
      this.reset();
      return;
    }
    const level = loudness(chunk);
    const isLoud = level > Math.max(QUIET, this.noise * OVER_NOISE);
    if (!this.clip) {
      if (!isLoud) this.noise = this.noise * 0.95 + level * 0.05;  // what the room sounds like
      this.loud = isLoud ? this.loud + 1 : 0;
      this.before.push(chunk.slice());
      if (this.before.length > PRE_ROLL) this.before.shift();
      if (this.loud >= START_AFTER) {
        this.clip = this.before;
        this.before = [];
        this.voiced = this.loud;
        this.quiet = 0;
        this.talking = true;
        this.onTalking(true);
      }
      return;
    }
    this.clip.push(chunk.slice());
    if (isLoud) this.voiced++;
    this.quiet = isLoud ? 0 : this.quiet + 1;
    if (this.quiet < END_AFTER && this.clip.length < MAX_CHUNKS) return;
    const { clip, voiced } = this;
    this.onTalking(false);
    this.reset();
    if (voiced >= MIN_VOICED) this.onSpeech(wav(clip));
  }
}
