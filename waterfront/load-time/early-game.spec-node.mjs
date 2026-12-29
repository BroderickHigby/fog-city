// The first page begins the game itself while somebody still looks at it (early-game.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRest, LEAST_GB, mayBeginGame, PART_MS, pressed } from './early-game.mjs';

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('only a computer with enough memory begins the game before the press', () => {
  assert.equal(mayBeginGame({ gb: LEAST_GB / 2 }), false);
  assert.ok(mayBeginGame({ gb: LEAST_GB }));
  assert.ok(mayBeginGame({ gb: undefined }), 'Safari and Firefox do not tell');
});

test('while nobody has pressed, the next part of the start waits for a pause that the browser has', async () => {
  let clock = 0, asked = false;
  const pauses = [], rest = createRest({ asked: () => asked, now: () => clock, idle: (go) => pauses.push(go) });
  clock += PART_MS - 1;
  assert.equal(rest(), undefined, 'small parts run together');
  clock += 1;
  let on = false;
  Promise.resolve(rest()).then(() => { on = true; });
  await settle();
  assert.deepEqual([on, pauses.length], [false, 1]);
  clock += 500; // (the browser was busy with the page)
  pauses.shift()();
  await settle();
  assert.ok(on);
  assert.equal(rest(), undefined, 'the time that it waited does not count');
  clock += 3 * PART_MS; asked = true;
  assert.equal(rest(), undefined, 'and from the press on nothing rests');
});

test('the first picture waits for the press, and until the page has shown the loading photo', async () => {
  assert.equal(pressed({ asked: () => true }), undefined, 'a page that asks for the game as it opens waits for nothing');
  const press = [], frames = [];
  let on = false;
  pressed({ asked: () => false, when: (run) => press.push(run), frame: (run) => frames.push(run) }).then(() => { on = true; });
  await settle();
  assert.deepEqual([on, press.length, frames.length], [false, 1, 0]);
  press[0]();
  await settle();
  assert.deepEqual([on, frames.length], [false, 1], 'pressed: the page draws first');
  frames[0]();
  assert.equal(on, false);
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.ok(on);
});
