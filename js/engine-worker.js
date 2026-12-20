// Runs the coach engine off the main thread so the board stays responsive.
import { chooseMove, analyze } from './engine.js';

self.onmessage = (e) => {
  const { id, type, args } = e.data;
  try {
    const result = type === 'play' ? chooseMove(args) : analyze(args);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
