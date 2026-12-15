import assert from 'node:assert/strict';
import test from 'node:test';
import { loopState } from './state.mjs';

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
