// The "Make video" sheet: pick the options, watch the video being drawn, then
// save or share it.

import { planVideo } from './director.js';
import { exportVideo, canMakeVideo } from './export.js';

const $ = (id) => document.getElementById(id);

export class VideoDialog {
  /**
   * @param {object} opts
   * @param {() => { rating: boolean, sound: boolean }} opts.settings
   * @param {() => void} opts.save
   */
  constructor(opts) {
    this.opts = opts;
    this.job = null;       // AbortController of the video being made
    this.file = null;
    $('video-close').addEventListener('click', () => this.close());
    $('video-sheet').addEventListener('click', (e) => e.target === $('video-sheet') && !this.job && this.close());
    $('video-make').addEventListener('click', () => (this.job ? this.cancel() : this.make()));
    $('video-share').addEventListener('click', () => this.share());
    for (const [id, key] of [['video-rating', 'rating'], ['video-sound', 'sound']]) {
      $(id).addEventListener('change', (e) => {
        this.opts.settings()[key] = e.target.checked;
        this.opts.save();
        if (this.file) this.status('Tap “Make it again” to use the new choice.');
      });
    }
  }

  /**
   * @param {object} game    see planVideo(); `rating` is the opponent's
   * @param {object} engine  see planVideo()
   */
  open(game, engine) {
    this.game = game;
    this.engine = engine;
    this.clear();
    const s = this.opts.settings();
    $('video-rating').checked = s.rating;
    $('video-sound').checked = s.sound;
    $('video-sheet').hidden = false;
    $('video-make').disabled = !canMakeVideo();
    this.status(canMakeVideo()
      ? 'The best moments of this game as a video for your phone, up to about 45 seconds long.'
      : 'This browser can’t make videos. On iPad or iPhone, update to iOS 16.4 or later.');
  }

  close() {
    this.cancel();
    this.clear();
    $('video-sheet').hidden = true;
  }

  cancel() {
    this.job?.abort();
  }

  /** Forgets the finished video. */
  clear() {
    const v = $('video-result');
    v.pause();
    v.removeAttribute('src');
    v.load();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.file = null;
    v.hidden = true;
    $('video-canvas').hidden = true;
    $('video-share').hidden = true;
    $('video-progress').hidden = true;
    $('video-make').textContent = 'Make video';
    $('video-make').classList.add('primary');
  }

  status(text) {
    $('video-status').textContent = text;
  }

  busy(on) {
    $('video-rating').disabled = on;
    $('video-sound').disabled = on;
    $('video-progress').hidden = !on;
    if (on) $('video-make').textContent = 'Stop';
  }

  async make() {
    this.clear();
    const job = (this.job = new AbortController());
    const s = this.opts.settings();
    const bar = $('video-progress');
    bar.value = 0;
    this.busy(true);
    // Keeps the screen on, because the work stops when it turns off.
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      this.status('Finding the best moments…');
      const plan = await planVideo({ ...this.game, rating: s.rating ? this.game.rating : null }, {
        analyze: (ply) => { job.signal.throwIfAborted(); return this.engine.analyze(ply); },
        ideas: (ply) => { job.signal.throwIfAborted(); return this.engine.ideas(ply); },
      }, (share) => (bar.value = share * 0.25));
      job.signal.throwIfAborted();
      $('video-canvas').hidden = false;
      this.status('Making the video. Keep the app open.');
      const { blob, silent } = await exportVideo(plan, {
        canvas: $('video-canvas'), sound: s.sound, signal: job.signal,
        onProgress: (share) => (bar.value = 0.25 + share * 0.75),
      });
      this.show(blob, silent);
    } catch (err) {
      $('video-canvas').hidden = true;
      $('video-make').textContent = 'Make video';
      if (job.signal.aborted) this.status('Stopped.');
      else {
        console.error(err);
        this.status(err.message === 'unsupported' ? 'This device can’t make videos in the browser.' : 'Something went wrong while making the video. Please try again.');
      }
    } finally {
      awake?.release().catch(() => {});
      this.job = null;
      this.busy(false);
    }
  }

  show(blob, silent) {
    this.file = new File([blob], 'chess-game.mp4', { type: 'video/mp4' });
    this.url = URL.createObjectURL(blob);
    const v = $('video-result');
    v.src = this.url;
    v.hidden = false;
    $('video-canvas').hidden = true;
    v.play().catch(() => {});  // some browsers wait for a tap
    $('video-share').hidden = false;
    $('video-share').textContent = this.canShare() ? 'Save or share' : 'Download';
    $('video-make').textContent = 'Make it again';
    $('video-make').classList.remove('primary');
    this.status(silent ? 'Done, but without sound: that needs iOS 26 or later.' : 'Done!');
  }

  canShare() {
    return Boolean(navigator.canShare?.({ files: [this.file] }));
  }

  async share() {
    if (!this.file) return;
    if (this.canShare()) {
      try {
        await navigator.share({ files: [this.file] });
      } catch (err) {
        if (err.name !== 'AbortError') this.status('Sharing didn’t work. Please try again.');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = this.url;
    a.download = this.file.name;
    a.click();
  }
}
