// LC_ALL=C node --test waterfront/sticky/sticky.spec-node.mjs
// The local record (store.mjs), the board stand-in and the automatic name (board.mjs), and the
// one-thumb steering help (thumb-help.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore, STORE_KEY } from './store.mjs';
import { autoName, cleanName, createLocalBoard, pickBoard, OPENING_RECORD } from './board.mjs';
import { thumbHelp } from './thumb-help.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('the shift record is stored locally: the best and the last 20', () => {
  const storage = memory(), a = createStore(storage);
  assert.deepEqual(a.shift(30000, 5), { best: 30000, isBest: true });
  assert.deepEqual(a.shift(20000, 4), { best: 30000, isBest: false });
  const b = createStore(storage);
  assert.equal(b.read().bestShift, 30000);
  assert.equal(b.read().shifts.length, 2);
  for (let i = 0; i < 30; i++) b.shift(100 * i, 5);
  assert.equal(b.read().shifts.length, 20);
  assert.deepEqual(b.opening(91.4, 3), { runs: 1, best: 91.4, bestPlace: 3 });
  assert.deepEqual(b.opening(88, 4), { runs: 2, best: 88, bestPlace: 3 });
  // (no storage, or a broken one: a fresh record, no throw)
  assert.equal(createStore(null).shift(5, 1).best, 5);
  assert.equal(createStore({ getItem: () => '{bad', setItem: () => { throw Error('full'); } }).shift(7, 1).best, 7);
});

test('the northbound opening keeps the old race, shifts and name intact across reloads', async () => {
  const storage = memory(), board = createLocalBoard(storage);
  const legacy = { runs: 8, best: 63, bestPlace: 1 };
  storage.setItem(STORE_KEY, JSON.stringify({ opening: legacy, bestShift: 1200, rides: 4, name: 'Golden Gull' }));
  await board.submit({ course: 'opening', name: 'Golden Gull', seconds: 63, place: 1 });
  const current = createStore(storage);
  assert.equal(current.read().opening.best, null);
  current.opening(92, 3);
  await board.submit({ course: OPENING_RECORD.id, name: 'Golden Gull', seconds: 92, place: 3 });
  const reloaded = createStore(storage).read();
  assert.deepEqual(reloaded.opening, { runs: 1, best: 92, bestPlace: 3 });
  assert.deepEqual([reloaded.name, reloaded.rides, reloaded.bestShift], ['Golden Gull', 4, 1200]);
  assert.deepEqual(JSON.parse(storage.getItem(STORE_KEY)).opening, legacy);
  assert.deepEqual((await board.top('opening')).map(r => r.seconds), [63]);
  assert.deepEqual((await board.top(OPENING_RECORD.id)).map(r => r.seconds), [92]);
});

test('an automatic two-word name, and names a player types', () => {
  assert.match(autoName(0), /^[A-Z][a-z]+ [A-Z][a-z]+( [A-Z][a-z]+)? \d\d$/);
  assert.notEqual(autoName(1), autoName(2));
  assert.equal(autoName(12345), autoName(12345));
  assert.equal(cleanName('  Foggy   Otter 42 '), 'Foggy Otter 42');
  assert.equal(cleanName('ab'), null);
  assert.equal(cleanName('x'.repeat(21)), null);
  assert.equal(cleanName('<script>'), null);
});

test('the local board keeps the best 10 runs; a profile board takes over when it is there', async () => {
  const board = createLocalBoard(memory());
  for (const s of [95, 88, 101, 90]) await board.submit({ course: 'opening', name: 'Foggy Otter 42', seconds: s, place: 2 });
  assert.deepEqual((await board.top('opening', 3)).map((r) => r.seconds), [88, 90, 95]);
  assert.equal(pickBoard(memory(), null).shared, false);
  const calls = [];
  const shared = pickBoard(null, { board: { submit: async (e) => calls.push(e), top: async () => [{ name: 'A', seconds: 1 }] } });
  assert.equal(shared.shared, true);
  await shared.submit({ course: 'opening', seconds: 9 });
  assert.equal(calls.length, 1);
});

test('one thumb: gentle gas with no pedal, and the wheel follows the street while the thumb is near the middle', () => {
  const road = { heading: .2, d: 0, lane: 0 };
  const idle = thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 5, heading: 0, road, thumb: 0 });
  assert.ok(idle.throttle > 0 && idle.steer > 0, JSON.stringify(idle));
  const turning = thumbHelp({ steer: -.8, throttle: 0, brake: 0 }, { speed: 10, heading: 0, road, thumb: -.8 });
  assert.equal(turning.steer, -.8);
  assert.equal(thumbHelp({ steer: 0, throttle: 0, brake: 1 }, { speed: 5, heading: 0, road, thumb: 0 }).throttle, 0);
  assert.equal(thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 5, heading: 0, road, thumb: 0, pedals: true }).throttle, 0);
  assert.equal(thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 20, heading: 0, road, thumb: 0 }).throttle, 0);
  // (a car turned across the street, into a side street: no pull back)
  assert.equal(thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 8, heading: 1.5, road, thumb: 0 }).steer, 0);
});

test('one thumb: the drive stick pulled down at a stop reverses; the help gas does not turn it into forward gas', () => {
  // (touch-driving.mjs: a pull at a standstill gives brake 0 and a negative throttle, which is reverse)
  const back = thumbHelp({ steer: 0, throttle: -.4, brake: 0 }, { speed: 0, heading: 0, road: null, thumb: 0 });
  assert.equal(back.throttle, -.4);
});

test('one thumb: no help gas when no thumb is on the screen (a player who lifts both thumbs to tap Get out)', () => {
  const lifted = thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 0, heading: 0, road: null, thumb: 0, held: false });
  assert.equal(lifted.throttle, 0);
  assert.ok(thumbHelp({ steer: 0, throttle: 0, brake: 0 }, { speed: 0, heading: 0, road: null, thumb: 0, held: true }).throttle > 0);
});
