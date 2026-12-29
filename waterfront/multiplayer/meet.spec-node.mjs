// Getting two drivers onto one street: where to look for it, and when an arrival by invite happens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MP_KEYS } from './protocol.mjs';
import { MEET, createArrival, mayTake, meetPoint, metres } from './meet.mjs';

const ana = { slot: 0, name: 'Ana', metres: 3000 }, ben = { slot: 2, name: 'Ben', metres: 900 };

test('the point is behind the other car, whichever way it faces', () => {
  const north = meetPoint({ x: 10, z: 20, heading: 0 });
  assert.deepEqual([north.x, north.z], [10, 20 + MEET.behind]);
  const east = meetPoint({ x: 10, z: 20, heading: Math.PI / 2 });
  assert.ok(Math.abs(east.x - (10 - MEET.behind)) < 1e-9 && Math.abs(east.z - 20) < 1e-9);
  assert.equal(metres({ x: 0, z: 0 }, { x: 3, z: 4 }), 5);
});

test('an invited driver goes to the driver who was there first, once free to', () => {
  const a = createArrival();
  assert.equal(a.step({ now: 0, targets: [ana], blocked: false }), null, 'nobody was invited');
  a.begin();
  assert.equal(a.step({ now: 0, targets: [ana], blocked: false }), null, 'not in the room yet');
  a.welcome(2, 1000);
  assert.equal(a.step({ now: 1000, targets: [], blocked: false }), null, 'nobody has said where they are');
  assert.equal(a.step({ now: 1000, targets: [ben, ana], blocked: true }), null, 'a fare is on');
  assert.deepEqual(a.step({ now: 2000, targets: [ben, ana], blocked: false }), { go: 0 });
  assert.equal(a.on, true, 'asked again until the car is there');
  a.gone();
  assert.equal(a.step({ now: 2500, targets: [ana], blocked: false }), null);
});

test('the first into a room stays put, so two people opening one link do not swap places', () => {
  const a = createArrival();
  a.begin(); a.welcome(0, 0);
  assert.equal(a.on, false);
  assert.equal(a.step({ now: 1, targets: [ana], blocked: false }), null);
});

test('already on the same street: nothing happens; never free: the player is told once', () => {
  const a = createArrival();
  a.begin(); a.welcome(1, 0);
  assert.equal(a.step({ now: 1, targets: [{ ...ana, metres: 20 }], blocked: false }), null);
  assert.equal(a.on, false);
  a.begin(); a.welcome(1, 0);
  assert.deepEqual(a.step({ now: MEET.waitMs, targets: [ana], blocked: true }), { late: 'Ana' });
  assert.equal(a.step({ now: MEET.waitMs + 1, targets: [ana], blocked: false }), null);
});

test('the multiplayer keys are nobody else\'s while driving (P opened photo mode as well, over the panel)', () => {
  for (const file of ['../main.js', '../album/index.js', '../playground/index.js']) {
    const taken = [...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/\b(?:k|key) === '([a-z])'/g)].map((m) => m[1]);
    assert.ok(taken.length, file + ' answers to keys');
    for (const key of Object.values(MP_KEYS)) assert.ok(!taken.includes(key), key + ' is taken in ' + file);
  }
});

// (2026-12-29, on the live site: six seconds into the Alcatraz heist the player was put a mile away beside another driver, and then into a race with them)
test('a mission, a challenge or Robot night is not interrupted: the room takes a player only when nothing has them', () => {
  assert.equal(mayTake({ stuck: null, tag: false, engaged: false }), true);
  assert.equal(mayTake({ stuck: null, tag: false, engaged: true }), false);
  assert.equal(mayTake({ stuck: 'Finish your fare first.', tag: false, engaged: false }), false);
  assert.equal(mayTake({ stuck: null, tag: true, engaged: false }), false);
  const online = readFileSync(new URL('./index.js', import.meta.url), 'utf8'), game = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(online, /mayTake\(\{ stuck: stuck\(\), tag: playing\(tag, room\?\.me\), engaged: engaged\(\) \}\)/);
  // the arrival beside a driver, the race with a driver nearby, and the "in" to such a race
  assert.equal(online.match(/leftAlone\(\)/g).length, 4, 'one rule, asked in three places');
  assert.match(game, /engaged: \(\) => Boolean\(outing \|\| missions\(\)\?\.live\?\.\(\)/);
});
