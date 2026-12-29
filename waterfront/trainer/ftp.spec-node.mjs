// Issue 744: one FTP question after a trainer is chosen on the start screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FTP, readFtp, withFtp, asksFtp, startingFtp } from './ftp.mjs';

test('a typed FTP is read in watts on the menu\'s steps, and nonsense gets a plain line', () => {
  assert.deepEqual(readFtp('230'), { watts: 230 });
  assert.deepEqual(readFtp(' 232 W '), { watts: 230 });
  assert.deepEqual(readFtp('233watts'), { watts: 235 });
  for (const bad of ['', 'abc', '2.5', '79', '601', '-200']) assert.ok(readFtp(bad).error, bad);
  assert.match(readFtp('900').error, /between 80 and 600/);
});

test('the FTP is asked once: a saved one is kept with everything else and not asked again', () => {
  const before = { gear: 'quick', ftp: 250, lifetime: { meters: 5 } };
  assert.equal(asksFtp(before), true, 'the old default 250 was never the rider\'s answer');
  const after = withFtp(before, 180);
  assert.deepEqual(after, { gear: 'quick', ftp: 180, ftpSet: true, lifetime: { meters: 5 } });
  assert.equal(asksFtp(after), false);
  assert.equal(startingFtp(after), 180);
  assert.equal(startingFtp({}), FTP.guess);
  assert.equal(asksFtp(null), true);
});

test('the start screen and Menu → Trainer agree on the range, and the game keeps what the start screen saves', () => {
  const menu = readFileSync(new URL('./menu.js', import.meta.url), 'utf8');
  assert.match(menu, new RegExp(`range\\(\\$\\('trainer-ftp'\\), ${FTP.min}, ${FTP.max}, ${FTP.step},`));
  const game = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const front = readFileSync(new URL('./front.js', import.meta.url), 'utf8');
  const key = (src) => src.match(/STORE_KEY = '([^']+)'/)?.[1];
  assert.equal(key(front), key(game), 'one store for both');
  assert.match(game, /ftpSet: kept\.ftpSet === true/);
  assert.match(game, /'fc-trainer-ftp'/);
  assert.match(front, /'fc-trainer-ftp'/);
});
