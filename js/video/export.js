// Turns a plan into an MP4 file, right on the device: draws every frame,
// compresses it with the browser's own encoder, and packs it up with the sound.

import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.js';
import { Scene, loadAssets, WIDTH, HEIGHT } from './scene.js';
import { renderSoundtrack } from './soundtrack.js';

export const FPS = 30;

const VIDEO = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'].map((codec) => ({ codec, width: WIDTH, height: HEIGHT, bitrate: 8e6, framerate: FPS }));
const AUDIO = [['mp4a.40.2', 'aac'], ['opus', 'opus']];

async function firstSupported(Encoder, configs) {
  for (const config of configs) {
    try {
      if ((await Encoder.isConfigSupported(config)).supported) return config;
    } catch {
      // Unknown codec: try the next one.
    }
  }
  return null;
}

export const canMakeVideo = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

/** Lets the page breathe, and waits while the encoder catches up. */
async function breathe(encoder) {
  do await new Promise((r) => setTimeout(r, 0));
  while (encoder.state === 'configured' && encoder.encodeQueueSize > 6);
}

/**
 * @param {object} plan  from planVideo()
 * @param {object} opts
 * @param {HTMLCanvasElement} opts.canvas  drawn on while it works, so it doubles as a preview
 * @param {boolean} [opts.sound]
 * @param {(share: number) => void} [opts.onProgress]
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<{ blob: Blob, silent: boolean }>}  silent: sound was asked for, but this browser can't add it
 */
export async function exportVideo(plan, { canvas, sound = true, onProgress = () => {}, signal }) {
  const video = canMakeVideo() && await firstSupported(VideoEncoder, VIDEO);
  if (!video) throw new Error('unsupported');
  let audio = null;
  if (sound && typeof AudioEncoder === 'function') {
    audio = await firstSupported(AudioEncoder, AUDIO.map(([codec]) => ({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })));
  }

  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const g = canvas.getContext('2d', { alpha: false });
  const scene = new Scene(plan, await loadAssets());
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: WIDTH, height: HEIGHT, frameRate: FPS },
    ...(audio && { audio: { codec: AUDIO.find(([c]) => c === audio.codec)[1], sampleRate: 48000, numberOfChannels: 2 } }),
  });

  let failed = null;
  const encoders = [];
  const open = (Encoder, config, add) => {
    const e = new Encoder({ output: add, error: (err) => (failed ||= err) });
    e.configure(config);
    encoders.push(e);
    return e;
  };
  const check = () => {
    signal?.throwIfAborted();
    if (failed) throw failed;
  };

  try {
    if (audio) {
      const buffer = await renderSoundtrack(plan);
      check();
      const enc = open(AudioEncoder, audio, (chunk, meta) => muxer.addAudioChunk(chunk, meta));
      const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
      const size = 4800;
      for (let i = 0; i < buffer.length; i += size) {
        const n = Math.min(size, buffer.length - i);
        const data = new Float32Array(n * 2);
        data.set(left.subarray(i, i + n));
        data.set(right.subarray(i, i + n), n);
        const chunk = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / 48000) * 1e6), data });
        enc.encode(chunk);
        chunk.close();
      }
      await enc.flush();
      check();
    }

    const enc = open(VideoEncoder, video, (chunk, meta) => muxer.addVideoChunk(chunk, meta));
    const frames = Math.round(plan.duration * FPS);
    for (let i = 0; i < frames; i++) {
      scene.draw(g, i / FPS);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i / FPS) * 1e6), duration: Math.round(1e6 / FPS) });
      enc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      frame.close();
      onProgress((i + 1) / frames);
      await breathe(enc);
      check();
    }
    await enc.flush();
    check();
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), silent: sound && !audio };
  } finally {
    for (const e of encoders) if (e.state !== 'closed') e.close();
  }
}
