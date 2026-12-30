// Tells the chess app that it is running inside the desktop app, and on what.
// Desktop-only features (the voice coach) look for window.desktop before they switch on.

const { contextBridge, ipcRenderer } = require('electron');

const version = process.argv.find((a) => a.startsWith('--app-version='))?.split('=')[1] ?? '';

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,  // 'darwin' on a Mac, 'win32' on Windows
  version,
  // Signing in with Google or Apple happens in the computer's browser. This opens the way back
  // (see main.js) and answers with the port the browser should return to.
  signIn: () => ipcRenderer.invoke('signin:listen'),
  // The coach's AI (see ai.js). The key goes in through connect() and never comes back out.
  ai: {
    status: () => ipcRenderer.invoke('ai:status'),
    connect: (key) => ipcRenderer.invoke('ai:connect', key),
    setModel: (model) => ipcRenderer.invoke('ai:setModel', model),
    disconnect: () => ipcRenderer.invoke('ai:disconnect'),
    chat: (request) => ipcRenderer.invoke('ai:chat', request),
    transcribe: (clip) => ipcRenderer.invoke('ai:transcribe', clip),
  },
  // The coach's natural voice (see voice.js). speak() answers with { audio, rate }.
  voice: {
    status: () => ipcRenderer.invoke('voice:status'),
    download: () => ipcRenderer.invoke('voice:download'),
    cancel: () => ipcRenderer.invoke('voice:cancel'),
    remove: () => ipcRenderer.invoke('voice:remove'),
    warm: () => ipcRenderer.invoke('voice:warm'),
    speak: (text, speed) => ipcRenderer.invoke('voice:speak', text, speed),
    onProgress: (fn) => { ipcRenderer.on('voice:progress', (_event, s) => fn(s)); },
  },
});
