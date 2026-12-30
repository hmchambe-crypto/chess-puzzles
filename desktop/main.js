// The desktop app: a window for Mac and Windows that shows the same chess app
// as the web. It loads the live site, so a feature added to the web app shows
// up here too, and the site's own offline cache keeps it working without a
// connection after the first run.
//
// Only the chess app's own pages open in this window. Every other link (a
// video, GitHub) opens in the computer's browser.

require('./keep-data');  // first, so that the app finds what it saved under its old name
const { app, BrowserWindow, ipcMain, Menu, session, shell, systemPreferences } = require('electron');
const http = require('node:http');
const path = require('node:path');
const ai = require('./ai');
const voice = require('./voice');

// CHESS_APP_URL points the window at another copy of the app, such as one served from this folder's parent while developing.
const APP_URL = new URL(process.env.CHESS_APP_URL || 'https://hmchambe-crypto.github.io/chess-puzzles/');
const OFFLINE_PAGE = path.join(__dirname, 'offline.html');
/** What the chess app may ask the computer for. Everything else is refused. */
const ALLOWED = new Set(['notifications', 'fullscreen', 'clipboard-sanitized-write']);

function inApp(url) {
  try {
    const u = new URL(url);
    return u.origin === APP_URL.origin && u.pathname.startsWith(APP_URL.pathname);
  } catch {
    return false;
  }
}

const isWebLink = (url) => /^https?:\/\//i.test(url);

// ---------- Signing in with Google or Apple ----------
//
// Google refuses to sign people in inside an app's own window, so the sign-in page opens in the
// computer's browser. To get back, the app holds a door open on this computer for a few minutes:
// the browser ends up at http://127.0.0.1:<port>/?code=…, and the window then loads the chess app
// with that code, which finishes the sign-in. The code is useless without a secret that never
// left this window (see js/online.js), so another program that sees it can't sign in with it.

const SIGNIN_TIME = 15 * 60 * 1000;
const DONE_PAGE = (ok) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Knight Sky</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1226;color:#eef2ff;font:20px/1.5 system-ui,sans-serif;text-align:center">
<div style="padding:24px"><h1 style="font-size:28px">${ok ? 'You’re signed in' : 'Signing in didn’t work'}</h1>
<p>${ok ? 'Go back to Knight Sky. You can close this tab.' : 'Go back to Knight Sky and try again. You can close this tab.'}</p></div>`;
let door = null;

function closeDoor() {
  clearTimeout(door?.timer);
  door?.server.close();
  door = null;
}

/** Opens the door and answers with its port. */
function openDoor() {
  closeDoor();
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const got = new URL(req.url, 'http://127.0.0.1').searchParams;
      if (req.method !== 'GET' || !(got.has('code') || got.has('error_description'))) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' }).end(DONE_PAGE(got.has('code')));
      closeDoor();
      const to = new URL(APP_URL);
      for (const key of ['code', 'error', 'error_description']) if (got.has(key)) to.searchParams.set(key, got.get(key).slice(0, 500));
      const [win] = BrowserWindow.getAllWindows();
      if (!win) return;
      win.loadURL(to.href);
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      door = { server, timer: setTimeout(closeDoor, SIGNIN_TIME) };
      resolve(server.address().port);
    });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 880,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#0b1226',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--app-version=${app.getVersion()}`],
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebLink(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (inApp(url)) return;
    event.preventDefault();
    if (isWebLink(url)) shell.openExternal(url);
  });
  // No connection and nothing saved yet (the very first run): say so, with a way to try again.
  win.webContents.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
    const ABORTED = -3;  // a newer page load replaced this one
    if (isMainFrame && code !== ABORTED && inApp(url)) win.loadFile(OFFLINE_PAGE, { query: { app: APP_URL.href } });
  });

  win.loadURL(APP_URL.href);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    // The microphone is for the coach's open mic. The camera is never allowed.
    const micOnly = (types) => Array.isArray(types) && types.length === 1 && types[0] === 'audio';
    session.defaultSession.setPermissionRequestHandler(async (wc, permission, done, details) => {
      if (!inApp(wc.getURL())) return done(false);
      if (permission !== 'media') return done(ALLOWED.has(permission));
      if (!micOnly(details.mediaTypes)) return done(false);
      // The Mac asks the person once, with the reason given in package.json.
      done(process.platform === 'darwin' ? await systemPreferences.askForMediaAccess('microphone') : true);
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin, details) =>
      inApp(`${origin}${APP_URL.pathname}`) && (permission === 'media' ? details.mediaType === 'audio' : ALLOWED.has(permission)));

    // Windows shows no menu bar; the Mac keeps its usual one (copy, paste, full screen, quit).
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

    ai.start(inApp);
    voice.start(inApp);
    ipcMain.handle('signin:listen', (event) => {
      if (!inApp(event.senderFrame?.url ?? '')) throw new Error('Not allowed.');
      return openDoor();
    });
    createWindow();
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
