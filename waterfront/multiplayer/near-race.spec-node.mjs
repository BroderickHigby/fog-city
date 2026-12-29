// Two real drivers next to each other start a race together (near-race.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEAR_RACE, createNearRace, nearestCourse, wantsIn } from './near-race.mjs';

const me = { x: 0, z: 0 };
const nat = (x = 10, z = 0) => ({ slot: 3, name: 'Natalie', x, z });

test('close for the hold time: the lower slot asks for the race, after one warning', () => {
  const n = createNearRace();
  assert.deepEqual(n.step({ now: 0, me, mySlot: 1, others: [nat()], free: true }), { warn: ['Natalie'] });
  assert.equal(n.step({ now: 1000, me, mySlot: 1, others: [nat()], free: true }), null);
  assert.deepEqual(n.step({ now: NEAR_RACE.holdMs, me, mySlot: 1, others: [nat()], free: true }), { propose: [3] });
});

test('the higher slot never asks: the other page does, and this one joins it', () => {
  const n = createNearRace();
  for (let t = 0; t <= 3 * NEAR_RACE.holdMs; t += 500) {
    const r = n.step({ now: t, me, mySlot: 5, others: [nat()], free: true });
    assert.ok(!r?.propose);
  }
});

test('too far, not free, or driving off before the hold: no race', () => {
  const far = createNearRace();
  for (let t = 0; t <= 2 * NEAR_RACE.holdMs; t += 500) assert.equal(far.step({ now: t, me, mySlot: 1, others: [nat(NEAR_RACE.metres + 5)], free: true }), null);
  const busy = createNearRace();
  for (let t = 0; t <= 2 * NEAR_RACE.holdMs; t += 500) assert.equal(busy.step({ now: t, me, mySlot: 1, others: [nat()], free: false }), null);
  const off = createNearRace();
  off.step({ now: 0, me, mySlot: 1, others: [nat()], free: true });
  off.step({ now: 2000, me, mySlot: 1, others: [nat(200)], free: true });
  // (back again: the hold starts over)
  assert.ok(!off.step({ now: 2500, me, mySlot: 1, others: [nat()], free: true })?.propose);
  assert.ok(!off.step({ now: 2500 + NEAR_RACE.holdMs - 100, me, mySlot: 1, others: [nat()], free: true })?.propose);
  assert.deepEqual(off.step({ now: 2500 + NEAR_RACE.holdMs, me, mySlot: 1, others: [nat()], free: true }), { propose: [3] });
});

test('after a race the two must part (or wait) before the next one', () => {
  const n = createNearRace();
  n.done([3], 0);
  for (let t = 0; t <= 3 * NEAR_RACE.holdMs; t += 500) assert.ok(!n.step({ now: t, me, mySlot: 1, others: [nat()], free: true })?.propose);
  // (parted: matched again)
  n.step({ now: 20_000, me, mySlot: 1, others: [nat(NEAR_RACE.apartMetres + 1)], free: true });
  n.step({ now: 21_000, me, mySlot: 1, others: [nat()], free: true });
  assert.deepEqual(n.step({ now: 21_000 + NEAR_RACE.holdMs, me, mySlot: 1, others: [nat()], free: true }), { propose: [3] });
  // (or the rest is over)
  const w = createNearRace();
  w.done([3], 0);
  w.step({ now: NEAR_RACE.restMs, me, mySlot: 1, others: [nat()], free: true });
  assert.deepEqual(w.step({ now: NEAR_RACE.restMs + NEAR_RACE.holdMs, me, mySlot: 1, others: [nat()], free: true }), { propose: [3] });
});

test('a page says "in" by itself only when named, not answered yet, and the proposer is really near', () => {
  const view = { phase: 'gather', by: 0, near: [3], in: [0], out: [] };
  assert.equal(wantsIn(view, 3, { x: 0, z: 0 }, { x: 20, z: 0 }), true);
  assert.equal(wantsIn(view, 4, { x: 0, z: 0 }, { x: 20, z: 0 }), false);
  assert.equal(wantsIn(view, 3, { x: 0, z: 0 }, { x: NEAR_RACE.trust + 1, z: 0 }), false);
  assert.equal(wantsIn({ ...view, in: [0, 3] }, 3, { x: 0, z: 0 }, { x: 20, z: 0 }), false);
  assert.equal(wantsIn({ ...view, near: undefined }, 3, { x: 0, z: 0 }, { x: 20, z: 0 }), false);
  assert.equal(wantsIn(view, 3, null, { x: 20, z: 0 }), false);
});

test('the race is on the course whose start is nearest', () => {
  const built = [{ id: 'wharf', startPose: { x: 500, z: 0 } }, { id: 'north', startPose: { x: 40, z: 30 } }, { id: 'none' }];
  assert.equal(nearestCourse(built, { x: 0, z: 0 }), 'north');
  assert.equal(nearestCourse([], { x: 0, z: 0 }), null);
});
