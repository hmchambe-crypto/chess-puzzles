// Tells the chess app that it is running inside the desktop app, and on what.
// Desktop-only features (the voice coach) look for window.desktop before they switch on.

const { contextBridge } = require('electron');

const version = process.argv.find((a) => a.startsWith('--app-version='))?.split('=')[1] ?? '';

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,  // 'darwin' on a Mac, 'win32' on Windows
  version,
});
