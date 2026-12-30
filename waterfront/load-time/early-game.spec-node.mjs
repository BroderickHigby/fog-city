// The game's own code runs behind the start menu while nobody has pressed yet (early-game.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { beginEarlyGame, createRest, hideAdded, PART_MS } from './early-game.mjs';

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the game begins behind the menu once, and not when the press was quicker', () => {
  let begun = 0;
  const begins = (asked) => beginEarlyGame(() => { begun++; }, { asked: () => asked, locks: null, page: null });
  assert.equal(begins(true), false, 'it has begun with the press');
  assert.equal(begun, 0);
  assert.equal(begins(false), true);
  assert.equal(begun, 1);
});

test('a page with the game behind its menu is not kept in memory for the Back button until somebody plays', async () => {
  const press = [], locks = [], page = null, asked = () => false;
  beginEarlyGame(() => {}, { asked, page, when: (run) => press.push(run), locks: { request(name, how, hold) { const held = hold(); locks.push([how.mode, held]); return held; } } });
  assert.equal(locks.length, 1);
  assert.equal(locks[0][0], 'shared', 'two tabs may both have the first page');
  let free = false;
  locks[0][1].then(() => { free = true; });
  await settle();
  assert.equal(free, false);
  press[0]();
  await settle();
  assert.ok(free, 'the press lets it go');
  let begun = false;
  assert.ok(beginEarlyGame(() => { begun = true; }, { asked, page, when() {}, locks: { request: () => Promise.reject(new Error('refused')) } }));
  await settle();
  assert.ok(begun, 'a browser that refuses the lock plays all the same');
});

test('what the game adds to the first page is not seen before the press, and what was there stays', () => {
  const element = (name) => { const has = new Set(); return { name, nodeType: 1, has, setAttribute: (key) => has.add(key), removeAttribute: (key) => has.delete(key) }; };
  const button = element('Start race'), row = element('Connect smart trainer'), late = element('Garage'), press = [], records = [];
  let tell = null, on = false;
  class Watch { constructor(run) { tell = run; } observe() { on = true; } takeRecords() { return records.splice(0); } disconnect() { on = false; } }
  hideAdded({ querySelectorAll: () => [button] }, { when: (run) => press.push(run), Watch });
  tell([{ addedNodes: [row, { nodeType: 3 }] }, { addedNodes: [button] }]); // (the menu puts its own button into another place)
  assert.deepEqual([...row.has, ...button.has], ['data-behind']);
  records.push({ addedNodes: [late] });
  press[0]();
  assert.deepEqual([row.has.size, late.has.size, on], [0, 0, false], 'the press shows all of it');
});

test('while nobody has pressed, the next part of the start waits for a pause that the browser has', async () => {
  let clock = 0, asked = false, answered = false;
  const pauses = [], shown = [], rest = createRest({ asked: () => asked, answered: () => answered, whenShown: (go) => shown.push(go), now: () => clock, idle: (go) => pauses.push(go) });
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
  // (pressed: the photo comes first, then all the rest in one go, which may be seconds)
  clock += 3 * PART_MS; asked = true; on = false;
  Promise.resolve(rest()).then(() => { on = true; });
  await settle();
  assert.deepEqual([on, pauses.length, shown.length], [false, 0, 1]);
  answered = true; shown.shift()();
  await settle();
  assert.ok(on);
  clock += 3 * PART_MS;
  assert.equal(rest(), undefined, 'and then nothing rests');
});

test('pressed while the start rests: its next part waits for the photo too', async () => {
  let clock = 0, asked = false, answered = false, on = false;
  const pauses = [], shown = [], rest = createRest({ asked: () => asked, answered: () => answered, whenShown: (go) => shown.push(go), now: () => clock, idle: (go) => pauses.push(go) });
  clock += PART_MS;
  Promise.resolve(rest()).then(() => { on = true; });
  asked = true;
  pauses.shift()(); // (the pause comes before the next frame does)
  await settle();
  assert.deepEqual([on, shown.length], [false, 1]);
  answered = true; shown.shift()();
  await settle();
  assert.ok(on);
});
