// Checks that the renamed app still finds what Chess Puzzles saved.
// Run with: npx electron test/keep-data.js
// Prints the data folder, the app's name and whether a secret can be encrypted, as JSON.

const { app, safeStorage } = require('electron');
require('../keep-data');

app.whenReady().then(() => {
  const out = { userData: app.getPath('userData'), name: app.getName(), encrypted: false };
  if (safeStorage.isEncryptionAvailable()) {
    out.encrypted = safeStorage.decryptString(safeStorage.encryptString('check')) === 'check';
  }
  console.log(JSON.stringify(out));
  app.exit(0);
});
