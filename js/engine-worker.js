// Runs the coach engine off the main thread so the board stays responsive.
import { chooseMove, analyze, ideas } from './engine.js';

const JOBS = { play: chooseMove, analyze, ideas };

self.onmessage = (e) => {
  const { id, type, args } = e.data;
  try {
    const result = JOBS[type](args);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
