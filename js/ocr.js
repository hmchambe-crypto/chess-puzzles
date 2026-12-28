// Reads the text in a picture, on this device. The picture goes to a worker in
// this page (Tesseract, in js/vendor/tesseract/), never over the network, and
// nothing of it is kept: the caller gets words with their places and that's all.
// The reader is about 7 MB, so it's only fetched the first time it's needed
// (the service worker keeps it after that).

const HERE = new URL('./vendor/tesseract/', import.meta.url).href;
const WIDE = 1800;        // small pictures are drawn up to about this wide, which the reader likes better
const MAX_SCALE = 3;
const MAX_SIDE = 4600;    // and nothing is drawn larger than this (long phone screenshots)
const MAX_BYTES = 30e6;

export class ReadError extends Error {}

/** Opens a picture file as something that can be drawn. Throws a ReadError with words for the player. */
export async function openPicture(blob) {
  if (!blob?.type?.startsWith('image/')) throw new ReadError('That isn’t a picture.');
  if (blob.size > MAX_BYTES) throw new ReadError('That picture is too large. A plain screenshot works best.');
  try { return await createImageBitmap(blob); } catch { throw new ReadError('That picture couldn’t be opened. Try a PNG or JPEG screenshot.'); }
}

/**
 * A canvas with (a part of) the picture in grey, dark letters on light, at a size the reader is good at,
 * and for every dot whether it was clearly green (1) or red (2): sites show gains and losses that way.
 */
function prepare(source, crop, zoom) {
  const sw = source.videoWidth || source.width, sh = source.videoHeight || source.height;
  const { x = 0, y = 0, w = sw - x, h = sh - y } = crop || {};
  const scale = zoom || Math.min(Math.max(1, Math.min(MAX_SCALE, WIDE / w)), MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  const tint = new Uint8Array(px.length / 4);
  let sum = 0;
  for (let i = 0; i < px.length; i += 16) sum += (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
  // A dark page (light letters) is turned over: the reader is surer of dark letters.
  // Coloured letters count by their strongest colour, so red and green numbers stay as clear as white ones.
  const dark = sum / (px.length / 16) < 128;
  for (let i = 0, j = 0; i < px.length; i += 4, j += 1) {
    const r = px[i], gr = px[i + 1], b = px[i + 2];
    if (gr > 90 && gr > r * 1.25 && gr > b * 1.25) tint[j] = 1;
    else if (r > 90 && r > gr * 1.5 && r > b * 1.5) tint[j] = 2;
    const v = dark ? 255 - Math.max(r, gr, b) : Math.min(r, gr, b);
    px[i] = px[i + 1] = px[i + 2] = v;
    px[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { canvas, scale, tint, x, y };
}

/** 'green', 'red' or '' for the letters in a box of the prepared picture. */
function tintOf(tint, width, { x0, y0, x1, y1 }) {
  let green = 0, red = 0;
  for (let y = Math.max(0, y0 | 0); y < y1; y += 1) {
    for (let i = y * width + Math.max(0, x0 | 0), end = y * width + Math.min(width, x1 | 0); i < end; i += 1) {
      if (tint[i] === 1) green += 1;
      else if (tint[i] === 2) red += 1;
    }
  }
  const least = Math.max(4, (x1 - x0) * (y1 - y0) * 0.03);
  if (green > least && green > red * 2) return 'green';
  if (red > least && red > green * 2) return 'red';
  return '';
}

/** Words that sit on one line of the picture become one row, left to right. */
export function rowsOf(words) {
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const rows = [];
  for (const w of sorted) {
    const mid = (w.y0 + w.y1) / 2;
    const row = rows.at(-1);
    if (row && mid > row.y0 && mid < row.y1) {
      row.words.push(w);
      row.y0 = Math.min(row.y0, w.y0);
      row.y1 = Math.max(row.y1, w.y1);
    } else rows.push({ y0: w.y0, y1: w.y1, words: [w] });
  }
  for (const row of rows) {
    row.words.sort((a, b) => a.x0 - b.x0);
    row.text = row.words.map((w) => w.text).join(' ');
  }
  return rows;
}

/**
 * Starts the reader. Resolves to { read(source, { crop }), close() }: read takes anything that can be
 * drawn (an ImageBitmap, a canvas, a video at its current frame), optionally only the part
 * crop = { x, y, w, h } of it, and resolves to
 *   { words: [{ text, conf: 0-100, tint: 'green' | 'red' | '', x0, y0, x1, y1 }], rows: [{ text, words, y0, y1 }] }
 * with places in the source's own pixels. Always close() it: that frees some 100 MB.
 * Throws a ReadError with words for the player when the reader can't be started.
 */
export async function openReader() {
  let worker;
  try {
    const { default: Tesseract } = await import('./vendor/tesseract/tesseract.esm.min.js');
    worker = await Tesseract.createWorker('eng', 1, {
      workerPath: `${HERE}worker.min.js`,
      corePath: `${HERE}tesseract-core-lstm.wasm.js`,
      langPath: HERE,
      gzip: true,
      cacheMethod: 'none',     // the service worker keeps the files; no second copy
      workerBlobURL: false,
    });
    // Sparse text: a screenshot is words scattered over a page, not paragraphs.
    await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '200', preserve_interword_spaces: '1' });
  } catch (err) {
    console.warn(err);
    worker?.terminate();
    throw new ReadError(navigator.onLine === false
      ? 'The text reader isn’t on this device yet. Go online once to fetch it, then it works offline.'
      : 'The text reader couldn’t start in this browser. Pasting the text works everywhere.');
  }
  return {
    async read(source, { crop, only = '', block = false, psm, zoom } = {}) {
      const { canvas, scale, tint, x, y } = prepare(source, crop, zoom);
      try {
        // `only` narrows the reader to those characters; `block` says the part is one tidy block of lines.
        await worker.setParameters({ tessedit_char_whitelist: only, tessedit_pageseg_mode: psm || (block ? '6' : '11') });
        const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
        const words = [];
        for (const block of data.blocks || []) for (const par of block.paragraphs) for (const line of par.lines) for (const w of line.words) {
          const text = w.text.trim();
          if (!text) continue;
          const b = w.bbox;
          words.push({ text, conf: Math.round(w.confidence), tint: tintOf(tint, canvas.width, b),
            x0: x + b.x0 / scale, y0: y + b.y0 / scale, x1: x + b.x1 / scale, y1: y + b.y1 / scale });
        }
        return { words, rows: rowsOf(words) };
      } finally {
        canvas.width = canvas.height = 0;   // the picture is gone from memory as soon as it's read
      }
    },
    close() { worker.terminate(); },
  };
}

/** Reads one picture file and lets go of everything. See openReader for what comes back. */
export async function readPicture(blob) {
  const bitmap = await openPicture(blob);
  let reader;
  try {
    reader = await openReader();
    return await reader.read(bitmap);
  } catch (err) {
    if (err instanceof ReadError) throw err;
    console.warn(err);
    throw new ReadError('The picture couldn’t be read here. Pasting the text works everywhere.');
  } finally {
    bitmap.close?.();
    reader?.close();
  }
}
