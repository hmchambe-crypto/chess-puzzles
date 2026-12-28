// Reads the text in a picture, on this device. The picture goes to a worker in
// this page (Tesseract, in js/vendor/tesseract/), never over the network, and
// nothing of it is kept: the caller gets words with their places and that's all.
// The reader is about 7 MB, so it's only fetched the first time it's needed
// (the service worker keeps it after that).

const HERE = new URL('./vendor/tesseract/', import.meta.url).href;
const WIDE = 2200;        // small pictures are drawn up to about this wide, which the reader likes better
const MAX_SIDE = 4600;    // and nothing is drawn larger than this (long phone screenshots)
const MAX_BYTES = 30e6;

export class ReadError extends Error {}

/** A canvas with the picture in grey, dark letters on light, at a size the reader is good at. */
async function prepare(blob) {
  if (!blob?.type?.startsWith('image/')) throw new ReadError('That isn’t a picture.');
  if (blob.size > MAX_BYTES) throw new ReadError('That picture is too large. A plain screenshot works best.');
  let bitmap;
  try { bitmap = await createImageBitmap(blob); } catch { throw new ReadError('That picture couldn’t be opened. Try a PNG or JPEG screenshot.'); }
  const scale = Math.min(Math.max(1, Math.min(3, WIDE / bitmap.width)), MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 16) sum += (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
  // A dark page (light letters) is turned over: the reader is surer of dark letters.
  // Coloured letters count by their strongest colour, so red and green numbers stay as clear as white ones.
  const dark = sum / (px.length / 16) < 128;
  for (let i = 0; i < px.length; i += 4) {
    const v = dark ? 255 - Math.max(px[i], px[i + 1], px[i + 2]) : Math.min(px[i], px[i + 1], px[i + 2]);
    px[i] = px[i + 1] = px[i + 2] = v;
    px[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { canvas, scale };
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
 * Reads a picture (a File or Blob). Resolves to
 *   { words: [{ text, conf: 0-100, x0, y0, x1, y1 }], rows: [{ text, words, y0, y1 }], width, height }
 * with places in the picture's own pixels. onProgress gets 0 to 1.
 * Throws a ReadError with words for the player when it can't.
 */
export async function readPicture(blob, { onProgress } = {}) {
  const { canvas, scale } = await prepare(blob);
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
      logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
    });
    // Sparse text: a screenshot is words scattered over a page, not paragraphs.
    await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '200', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
    const words = [];
    for (const block of data.blocks || []) for (const par of block.paragraphs) for (const line of par.lines) for (const w of line.words) {
      const text = w.text.trim();
      if (!text) continue;
      const { x0, y0, x1, y1 } = w.bbox;
      words.push({ text, conf: Math.round(w.confidence), x0: x0 / scale, y0: y0 / scale, x1: x1 / scale, y1: y1 / scale });
    }
    return { words, rows: rowsOf(words), width: canvas.width / scale, height: canvas.height / scale };
  } catch (err) {
    if (err instanceof ReadError) throw err;
    console.warn(err);
    throw new ReadError(navigator.onLine === false
      ? 'The text reader isn’t on this device yet. Go online once to fetch it, then it works offline.'
      : 'The picture couldn’t be read here. Pasting the text works everywhere.');
  } finally {
    // The picture is gone from memory as soon as it's read.
    canvas.width = canvas.height = 0;
    worker?.terminate();
  }
}
