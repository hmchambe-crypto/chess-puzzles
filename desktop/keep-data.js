// The app used to be called Chess Puzzles. What it saved under that name must
// outlive the new one: the folder with the sign-in, progress and Coach AI
// settings, and on a Mac the keychain entry that unlocks the saved OpenAI key.
// Both are found by the app's name, so the app starts under the old name,
// pins the folder, and takes its real name once it is ready.
// Load this before anything else in main.js.

const { app } = require('electron');
const path = require('node:path');

const OLD_NAME = 'Chess Puzzles';
const NAME = 'Knight Sky';

app.setName(OLD_NAME);
app.setPath('userData', path.join(app.getPath('appData'), OLD_NAME));
app.whenReady().then(() => app.setName(NAME));

module.exports = { OLD_NAME, NAME };
