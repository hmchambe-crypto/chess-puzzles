// Talks to the engine in a worker (js/engine-worker.js), or runs it on the main
// thread where workers don't load.

export class EngineClient {
  constructor() {
    this.pending = new Map();
    this.nextId = 1;
    this.queue = Promise.resolve();
    try {
      this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
      };
      this.worker.onerror = () => this.useInline();
    } catch {
      this.useInline();
    }
  }

  useInline() {
    if (this.inline) return;
    this.worker?.terminate();
    this.worker = null;
    this.inline = import('./engine.js');
    // Anything that was waiting on the worker is re-run here.
    for (const [, p] of this.pending) this.runInline(p);
    this.pending.clear();
  }

  runInline(p) {
    this.inline.then((eng) => {
      setTimeout(() => {
        try {
          p.resolve({ play: eng.chooseMove, analyze: eng.analyze, ideas: eng.ideas }[p.type](p.args));
        } catch (err) {
          p.reject(err);
        }
      }, 0);
    });
  }

  request(type, args) {
    return new Promise((resolve, reject) => {
      const p = { type, args, resolve, reject };
      if (!this.worker) return this.runInline(p);
      const id = this.nextId++;
      this.pending.set(id, p);
      this.worker.postMessage({ id, type, args });
    });
  }
}
