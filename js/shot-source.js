// Frames out of what the player picked: a screen recording (stepped through with
// a <video> that is never shown) or pictures. Each grab gives one frame's pixels
// to js/puzzle-shots.js. The file is read where it is, on this device; when
// close() is called nothing of it is left.

import { ReadError } from './ocr.js';

const MAX_WIDE = 900;      // frames are drawn at most this wide: plenty to tell digits apart, and quick
const SEEK_WAIT = 8000;    // ms before a frame that won't come is given up on

function once(target, name, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`no ${name}`)); }, ms);
    const ok = () => { off(); resolve(); };
    const bad = () => { off(); reject(new Error('media error')); };
    const off = () => { clearTimeout(timer); target.removeEventListener(name, ok); target.removeEventListener('error', bad); };
    target.addEventListener(name, ok);
    target.addEventListener('error', bad);
  });
}

function surface(width, height) {
  const scale = Math.min(1, MAX_WIDE / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  return { canvas, g: canvas.getContext('2d', { willReadFrequently: true }) };
}

const frameOf = ({ canvas, g }) => ({ image: canvas, rgba: g.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });

/** A recording: { length (seconds), grab(t), close() }. Throws a ReadError with words for the player. */
export async function recordingSource(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const close = () => { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); };
  try {
    video.src = url;
    await once(video, 'loadeddata', 30000);
    // Some recordings don't say how long they are until the end has been looked for.
    if (!Number.isFinite(video.duration)) {
      video.currentTime = 1e7;
      await once(video, 'seeked', SEEK_WAIT).catch(() => {});
    }
    if (!Number.isFinite(video.duration) || !video.videoWidth) throw new Error('no length');
  } catch {
    close();
    throw new ReadError('This browser can’t open that recording. Screenshots of the list work too.');
  }
  const draw = surface(video.videoWidth, video.videoHeight);
  return {
    length: video.duration,
    async grab(t) {
      const at = Math.min(Math.max(0, t), Math.max(0, video.duration - 0.01));
      if (Math.abs(video.currentTime - at) > 0.001 || video.seeking) {
        video.currentTime = at;
        try { await once(video, 'seeked', SEEK_WAIT); } catch { return null; }
      }
      draw.g.drawImage(video, 0, 0, draw.canvas.width, draw.canvas.height);
      return frameOf(draw);
    },
    close() { draw.canvas.width = draw.canvas.height = 0; close(); },
  };
}

/** Pictures: { count, grab(i), close() }, in the order they were made where the files say. */
export function picturesSource(files) {
  const list = [...files].sort((a, b) => (a.lastModified || 0) - (b.lastModified || 0) || a.name.localeCompare(b.name));
  let draw = null;
  return {
    count: list.length,
    async grab(i) {
      let bitmap;
      try { bitmap = await createImageBitmap(list[i]); } catch { return null; }
      if (draw) draw.canvas.width = draw.canvas.height = 0;
      draw = surface(bitmap.width, bitmap.height);
      draw.g.drawImage(bitmap, 0, 0, draw.canvas.width, draw.canvas.height);
      bitmap.close?.();
      return frameOf(draw);
    },
    close() { if (draw) draw.canvas.width = draw.canvas.height = 0; },
  };
}
