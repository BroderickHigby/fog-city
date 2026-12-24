import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { watchPlayer } from './radio-watch.mjs';

/** Sixty pictures a second for some seconds: how the player moves (seconds a second), and when it was woken. */
function run(look, player, clock, seconds, { speed = 1, plays = true } = {}) {
  for (const end = clock.now + seconds * 1000; clock.now < end; clock.now += 1000 / 60) { player.currentTime += speed / 60; look(clock.now, plays); }
}
function radio() {
  const player = { currentTime: 0 }, clock = { now: 5000 }, wakes = [], look = watchPlayer(player, () => wakes.push(Math.round(clock.now / 100) / 10));
  return { player, clock, wakes, look };
}

test('a radio that plays is left alone', () => {
  const { player, clock, wakes, look } = radio();
  run(look, player, clock, 60);
  assert.deepEqual(wakes, []);
});

test('a radio that stands still for four seconds is woken, and again until it plays', () => {
  const { player, clock, wakes, look } = radio();
  run(look, player, clock, 132);
  const stood = clock.now / 1000;
  run(look, player, clock, 9.5, { speed: 0 });
  assert.equal(wakes.length, 2, `woken at ${wakes.join(' s, ')} s`);
  assert.ok(wakes[0] - stood >= 4 && wakes[0] - stood <= 5.2 && wakes[1] - wakes[0] >= 4, `stood from ${stood.toFixed(1)} s, woken at ${wakes.join(' s and ')} s`);
  run(look, player, clock, 60);
  assert.equal(wakes.length, 2, 'it plays again');
});

test('a radio that ought to be silent is never woken, and gets its four seconds when it begins again', () => {
  const { player, clock, wakes, look } = radio();
  run(look, player, clock, 3);
  run(look, player, clock, 60, { speed: 0, plays: false });
  run(look, player, clock, 3.5, { speed: 0 });
  assert.deepEqual(wakes, []);
});

test('a radio whose file broke off is left to the one who gets it again', () => {
  const { player, clock, wakes, look } = radio();
  run(look, player, clock, 132);
  player.error = { code: 2 };
  run(look, player, clock, 12, { speed: 0 });
  player.error = null;
  run(look, player, clock, 3.5, { speed: 0 });
  assert.deepEqual(wakes, [], 'and it has its four seconds afterwards');
  run(look, player, clock, 3, { speed: 0 });
  assert.equal(wakes.length, 1);
});

test("the radio begins again by itself, without the player's own loop", () => {
  // (WebKit on Linux, https://bugs.webkit.org/show_bug.cgi?id=302541: a large file with `loop`, and the page never answers again. 3 of 3 starts on GitHub, 2026-12-24.)
  const code = readFileSync(new URL('./sound.js', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /\.loop\s*=|setAttribute\(['"]loop/);
  assert.match(code, /player\.addEventListener\('ended'/);
});

test('a silent test drive does not mute the player', () => {
  // (the iPhone simulator, 2026-12-24: WebKit finds no sound in a muted player, takes the song for over and starts it again, 350 times a second)
  const code = fs.readFileSync(new URL('./sound.js', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /\.muted\s*=|setAttribute\(['"]muted/);
  assert.match(code, /const level = \(\) => \(on && !quiet \? LEVEL : 0\)/, 'the volume of the whole game is 0 then');
});
