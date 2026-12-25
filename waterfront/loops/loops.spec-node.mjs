import assert from 'node:assert/strict';
import test from 'node:test';
import { loopState, readPlayground } from './state.mjs';
import { createNoteQueue, NOTE_MS } from '../hud-notes/queue.mjs';

const car = { x: 0, z: 0, speed: 10 };
const driving = { mode: 'driver', car, walking: null, riding: null, fare: null, menuOpen: false, autopilot: false };

test('free roam at the wheel is free; the start screen and a menu are not', () => {
  const s = loopState(driving);
  assert.equal(s.free, true);
  assert.equal(s.driving, true);
  assert.equal(s.hold, false);
  assert.equal(loopState({ ...driving, mode: 'intro' }).free, false);
  assert.equal(loopState({ ...driving, mode: 'intro' }).hold, true);
  const menu = loopState({ ...driving, menuOpen: true });
  assert.equal(menu.free, false);
  assert.equal(menu.driving, true);
  assert.equal(menu.hold, true);
});

test('a race, a Playground run, a fare, a shift and the autopilot each take free roam away', () => {
  assert.equal(loopState(driving, { racing: true }).free, false);
  assert.equal(loopState(driving, { racing: true }).hold, true);
  const run = loopState(driving, { run: { id: 'drift-beach', kind: 'drift' } });
  assert.equal(run.free, false);
  assert.equal(run.hold, true);
  assert.deepEqual(run.run, { id: 'drift-beach', kind: 'drift' });
  assert.equal(loopState({ ...driving, fare: { phase: 'pickup' } }).free, false);
  assert.equal(loopState({ ...driving, fare: { phase: 'pickup' } }).fare, 'pickup');
  assert.equal(loopState({ ...driving, fare: { phase: 'drop' } }).fare, 'drop');
  assert.equal(loopState({ ...driving, fare: { phase: 'drop' } }).hold, false, 'a note may still show during a fare');
  assert.equal(loopState(driving, { shift: true }).free, false);
  assert.equal(loopState({ ...driving, autopilot: true }).free, false);
});

test('a Playground card (start or result) holds the HUD columns but keeps free roam', () => {
  const card = loopState(driving, { card: true });
  assert.equal(card.card, true);
  assert.equal(card.hold, true, 'the columns step aside: the card has buttons where they are on a small window');
  assert.equal(card.free, true);
  assert.equal(card.roam, true);
  assert.equal(loopState(driving).card, false);
});

test('roam is free roam and the way to a rider, never with a rider on board', () => {
  assert.equal(loopState(driving).roam, true);
  assert.equal(loopState({ ...driving, fare: { phase: 'pickup' } }).roam, true);
  assert.equal(loopState({ ...driving, fare: { phase: 'drop' } }).roam, false);
  assert.equal(loopState(driving, { shift: true }).roam, false);
  assert.equal(loopState(driving, { racing: true }).roam, false);
  assert.equal(loopState(driving, { run: { id: 'a', kind: 'jump' } }).roam, false);
  assert.equal(loopState({ ...driving, menuOpen: true }).roam, false);
  assert.equal(loopState({ ...driving, walking: { x: 0, z: 0 } }).roam, false);
});

test('loose: whenever nobody is on board, also while a shift is on; never in the daily shift', () => {
  assert.equal(loopState(driving).loose, true);
  // (a booked rider starts a shift by themself: this is every way to a rider)
  assert.equal(loopState({ ...driving, fare: { phase: 'pickup' } }, { shift: true }).loose, true);
  assert.equal(loopState(driving, { shift: true }).loose, true, 'between two fares');
  assert.equal(loopState({ ...driving, fare: { phase: 'drop' } }, { shift: true }).loose, false);
  assert.equal(loopState(driving, { shift: true, daily: true }).loose, false);
  for (const on of [{ racing: true }, { run: { id: 'a', kind: 'jump' } }, { mission: true }, { quiet: true }]) assert.equal(loopState(driving, on).loose, false, JSON.stringify(on));
  for (const g of [{ menuOpen: true }, { autopilot: true }, { walking: { x: 0, z: 0 } }, { mode: 'intro' }, { mode: 'flight' }, { riding: 'tram' }]) assert.equal(loopState({ ...driving, ...g }).loose, false, JSON.stringify(g));
});

test('a finished or expired fare is no fare', () => {
  for (const phase of ['complete', 'expired']) {
    const s = loopState({ ...driving, fare: { phase } });
    assert.equal(s.fare, null);
    assert.equal(s.free, true);
  }
});

test('on foot, on a streetcar, riding along and flying are not driving', () => {
  const foot = loopState({ ...driving, walking: { x: 1, z: 2 } });
  assert.equal(foot.onFoot, true);
  assert.equal(foot.driving, false);
  assert.equal(foot.free, false);
  assert.equal(loopState({ ...driving, riding: 'tram' }).driving, false);
  assert.equal(loopState({ ...driving, riding: 'car' }).free, true, 'another car taken from the street is still driving');
  assert.equal(loopState({ ...driving, mode: 'tour' }).driving, false);
  assert.equal(loopState({ ...driving, mode: 'flight' }).free, false);
});

test('the city map open holds the HUD (the notes wait) and keeps free roam', () => {
  const s = loopState(driving, { map: true });
  assert.equal(s.map, true);
  assert.equal(s.hold, true, 'the map covers the notes: a note shown under it would run out unseen');
  assert.equal(s.free, true, 'the map does not stop the game: the car is still the player\'s');
  assert.equal(s.roam, true);
  assert.equal(s.card, false);
  assert.equal(loopState(driving).map, false);
  assert.equal(loopState(driving).hold, false);
});

test('a note that comes while the map is open waits, and shows once the map is shut', () => {
  const q = createNoteQueue();
  const hold = (map) => loopState(driving, { map }).hold;
  q.push({ title: 'Relic found', priority: 2 }, 0);
  assert.equal(q.tick(10, { hold: hold(true) }), null, 'not under the map');
  assert.equal(q.tick(30_000, { hold: hold(true) }), null, 'a big note waits as long as the map is open');
  assert.equal(q.tick(30_001, { hold: hold(false) }).title, 'Relic found');
  assert.equal(q.tick(30_001 + NOTE_MS[2] - 1, { hold: hold(false) }).title, 'Relic found', 'its whole time, from when it shows');
});

test('the Playground hook read each frame: phase, challenge and map, and nothing from a broken or missing one', () => {
  const out = { phase: null, id: null, map: false };
  let open = false;
  const hook = { phase: () => 'free', currentId: () => null, mapOpen: () => open, state: () => { throw new Error('not read: it builds a whole object'); } };
  assert.equal(readPlayground(hook, out), out, 'one object, filled again');
  assert.deepEqual(out, { phase: 'free', id: null, map: false });
  open = true;
  assert.deepEqual(readPlayground(hook, out), { phase: 'free', id: null, map: true });
  assert.deepEqual(readPlayground({ phase: () => 'run', currentId: () => 'jump-x' }), { phase: 'run', id: 'jump-x', map: false }, 'a hook without mapOpen(): no map');
  assert.deepEqual(readPlayground({ state: () => ({ phase: 'intro', id: 'trial-y', mapOpen: true }) }), { phase: 'intro', id: 'trial-y', map: true }, 'an older hook: state() only');
  assert.deepEqual(readPlayground({ phase: () => { throw new Error('broken'); } }, out), { phase: null, id: null, map: false });
  assert.deepEqual(readPlayground(null), { phase: null, id: null, map: false });
  assert.deepEqual(readPlayground(undefined), { phase: null, id: null, map: false });
});
