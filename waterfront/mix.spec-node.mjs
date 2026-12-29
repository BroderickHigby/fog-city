// The level of the whole game (mix.mjs), and where the game sets it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUS_LEVEL, busLevel } from './mix.mjs';

const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');

test('the game is silent with the sound off, in the view from the air and in a hidden tab, and only then', () => {
  assert.equal(busLevel(), BUS_LEVEL);
  assert.equal(busLevel({ muted: false, air: false, hidden: false }), BUS_LEVEL);
  for (const why of ['muted', 'air', 'hidden']) assert.equal(busLevel({ [why]: true }), 0, why);
});

test('a tab that goes behind another one silences the game: no frame runs there that could end a band\'s tune or the engine', () => {
  assert.match(main, /addEventListener\('visibilitychange', \(\) => \{\s*setLevel\(\);/);
  assert.match(main, /function setLevel\(\) \{.*hidden: document\.hidden/);
  assert.equal(main.match(/bus\.gain\./g).length, 1, 'one place sets the level, or two would fight about it');
});

test('a band in the street steps back for every voice: Dax, the street and Bay FM\'s host', () => {
  assert.match(main, /streetMusic\?\.frame\(\{.*line: lineOnAir \|\| Boolean\(radio\?\.onAir\(\)\)/);
});

test('no remark in the street is heard while somebody answers the player', () => {
  assert.match(main, /const listen = onFootNow [^;]*&& !smallTalk\?\.busy;/);
});
