// Checks that the coach's natural voice works: node test/voice.js <folder or app.asar> <model.onnx>
// The build runs it with the packaged app itself, to be sure that the voice's parts were packed for that system.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const [root, model] = process.argv.slice(2).map((p) => path.resolve(p));
const { toSounds } = require(path.join(root, 'voice-words.js'));
const { load, speak } = require(path.join(root, 'voice-engine.js'));

function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) process.exitCode = 1;
}

(async () => {
  // The app refuses a model whose fingerprint is not the one written in voice.js.
  const wanted = /sha256: '([0-9a-f]{64})'/.exec(fs.readFileSync(path.join(root, 'voice.js'), 'utf8'))[1];
  check(crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex') === wanted, 'the model is the one the app expects');

  check(toSounds('Knight to f3.') === toSounds('Knight to F three.'), 'squares are read as a letter and a number');
  check(toSounds('Nf3') === toSounds('knight F three'), 'written moves are read as words');
  check(toSounds('The a4 pawn').includes('ˈA fˈɔɹ'), 'the a-file is not read as "uh"');
  const unknown = [];
  toSounds('Careful: your bishop can be taken, and nothing protects it. They castled queenside and attacked the pinned knights.', unknown);
  check(!unknown.length, `everyday coach words are known${unknown.length ? `, but not: ${unknown}` : ''}`);

  await load(model);
  await speak('Ready.');
  const started = performance.now();
  const { audio, rate } = await speak('Knight to f3. That attacks the queen, and your king is ready to castle.', 0.95);
  const took = (performance.now() - started) / 1000;
  const length = audio.length / rate;
  const loud = Math.sqrt(audio.reduce((sum, x) => sum + x * x, 0) / audio.length);
  check(length > 3 && length < 9, `the sentence lasts ${length.toFixed(1)} s`);
  check(loud > 0.01 && loud < 0.5, `it has sound in it (${loud.toFixed(3)})`);
  console.log(`made in ${took.toFixed(1)} s, ${(length / took).toFixed(1)}x as fast as it is spoken`);
  process.exit();
})().catch((err) => { console.error(err); process.exit(1); });
