// Tells someone using the desktop app when a newer one can be downloaded.
// Almost everything updates by itself, because the desktop app shows this
// website. Only the app around it (desktop/: the microphone, the AI
// connection) needs a new download, and its version is desktop/package.json.

const DOWNLOADS = 'https://github.com/hmchambe-crypto/chess-puzzles/releases/';
const FILES = { darwin: 'download/desktop/Chess-Puzzles-mac.dmg', win32: 'download/desktop/Chess-Puzzles-windows.exe' };
const HOW = {
  darwin: 'Open the download and drag Chess Puzzles to Applications, replacing the old one.',
  win32: 'Close Chess Puzzles, then run the download.',
};
const LATER = 'desktop-update-later';  // the version someone asked not to be told about again

const $ = (id) => document.getElementById(id);

/** Whether version a ("0.10.1") is newer than b. */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

/** Shows the "Update available" bar if this is a desktop app older than the newest one. */
export async function checkForUpdate() {
  const mine = globalThis.desktop?.version;
  if (!mine) return;
  let latest;
  try {
    latest = (await (await fetch('desktop/package.json')).json()).version;
  } catch {
    return;  // offline: ask again next time
  }
  if (!newer(latest, mine) || localStorage.getItem(LATER) === latest) return;
  const { platform } = globalThis.desktop;
  $('update-how').textContent = HOW[platform] || '';
  $('update-get').href = DOWNLOADS + (FILES[platform] || 'tag/desktop');
  $('update-later').addEventListener('click', () => {
    localStorage.setItem(LATER, latest);
    $('update-bar').hidden = true;
  });
  $('update-bar').hidden = false;
}
