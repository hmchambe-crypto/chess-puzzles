// Works out endgame tablebases off the main thread (see js/endgame-tb.js),
// so the board stays responsive while it does.
import { build, inOrder } from './endgame-tb.js';

self.onmessage = (e) => {
  const { names } = e.data;
  try {
    const built = {};
    for (const name of inOrder(names)) built[name] = build(name, built);
    const tables = names.map((name) => built[name]);
    self.postMessage({ tables }, tables.map((t) => t.data.buffer));
  } catch (err) {
    self.postMessage({ error: String(err?.message || err) });
  }
};
