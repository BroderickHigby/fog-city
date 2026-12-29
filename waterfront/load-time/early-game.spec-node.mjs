// The first page begins the game itself while somebody still looks at it (early-game.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { beginEarlyGame, createRest, hideAdded, LEAST_GB, PART_MS, pressed } from './early-game.mjs';

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('only a computer with enough memory and the highest picture level begins the game before the press', async () => {
  const begins = (quality, more) => { let begun = 0; const said = beginEarlyGame(() => { begun++; }, { quality, gb: LEAST_GB, locks: null, ...more }); assert.equal(begun, said ? 1 : 0); return said; };
  assert.equal(begins({ level: 'high' }, { gb: LEAST_GB / 2 }), false);
  assert.ok(begins({ level: 'high' }));
  assert.equal(begins({ level: 'high' }, { gb: undefined }), false, 'Safari and Firefox do not tell: the game begins at the press there');
  const medium = { level: 'medium' };
  for (const quality of [medium, { level: 'low' }, { level: 'high', cinema: true }]) assert.equal(begins(quality), false, `${quality.level}, ${quality.cinema}: its level goes into the address at the press`);
  assert.ok(!Object.isFrozen(medium), 'and may still change until then');
});

test('a game that begins before the press keeps its picture level, and its page is not kept in memory for the Back button until somebody plays', async () => {
  const quality = { level: 'high', source: 'auto' }, asked = [], locks = [];
  beginEarlyGame(() => {}, { quality, gb: LEAST_GB, when: (run) => asked.push(run), locks: { request(name, how, hold) { const held = hold(); locks.push([how.mode, held]); return held; } } });
  assert.ok(Object.isFrozen(quality));
  assert.equal(locks.length, 1);
  assert.equal(locks[0][0], 'shared', 'two tabs may both have the first page');
  let free = false;
  locks[0][1].then(() => { free = true; });
  await settle();
  assert.equal(free, false);
  asked[0]();
  await settle();
  assert.ok(free, 'the press lets it go');
  let begun = false;
  assert.ok(beginEarlyGame(() => { begun = true; }, { quality: { level: 'high' }, gb: LEAST_GB, locks: { request: () => Promise.reject(new Error('refused')) } }));
  await settle();
  assert.ok(begun, 'a browser that refuses the lock plays all the same');
});

test('what the game adds to the first page is not seen before the press, and what was there stays', () => {
  const element = (name) => { const has = new Set(); return { name, nodeType: 1, has, setAttribute: (key) => has.add(key), removeAttribute: (key) => has.delete(key) }; };
  const button = element('Play Online'), row = element('Connect smart trainer'), late = element('Garage'), press = [], records = [];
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
