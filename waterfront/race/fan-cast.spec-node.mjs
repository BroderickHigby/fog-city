import assert from 'node:assert/strict';
import test from 'node:test';
import { castFans, nextOutfit, NEAR_M, KEEP_M, HOLD_M, TWINS } from './fan-cast.mjs';

const COUNT = 14;
const row = (n, step = 2, from = 3) => Array.from({ length: n }, (_, i) => ({ id: i, distance: from + i * step, own: i % COUNT, cast: undefined, held: false }));
const only = (...loaded) => (i) => loaded.includes(i);
const all = () => true;

test('with no outfit loaded nobody is skinned, and the nearest fan names the first outfit to load', () => {
  const fans = row(20);
  assert.equal(castFans(fans, 10, () => false, COUNT).size, 0);
  assert.equal(nextOutfit(fans, () => undefined), fans[0].own);
  // An outfit that is loading, ready or failed is not asked for again.
  const asked = new Set([0, 1, 2]);
  assert.equal(nextOutfit(fans, (i) => (asked.has(i) ? 'loading' : undefined)), 3);
  assert.equal(nextOutfit(fans.slice(0, 3), (i) => (asked.has(i) ? 'failed' : undefined)), -1);
});

test('one loaded outfit already puts people at the front: the nearest borrow it, never more than two alike', () => {
  const fans = row(20);
  // (outfit 13's own fan stands past the ring)
  const cast = castFans(fans, 10, only(13), COUNT);
  assert.equal(cast.size, TWINS);
  assert.deepEqual([...cast.keys()].map(f => f.id), [0, 1]);
  assert.ok([...cast.values()].every(i => i === 13));
});

test('five loaded outfits fill all ten bodies with the ten nearest fans', () => {
  const fans = row(20);
  const cast = castFans(fans, 10, only(1, 4, 6, 9, 12), COUNT);
  assert.equal(cast.size, 10);
  assert.deepEqual([...cast.keys()].map(f => f.id).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const worn = new Map();
  for (const i of cast.values()) worn.set(i, (worn.get(i) ?? 0) + 1);
  assert.ok([...worn.values()].every(n => n <= TWINS));
  // Fans whose own outfit is loaded wear their own.
  for (const [f, i] of cast) if ([1, 4, 6, 9, 12].includes(f.own)) assert.equal(i, f.own);
});

test('a fan keeps a borrowed body when their own outfit arrives, while they stay in view', () => {
  const fans = row(12);
  const first = castFans(fans, 10, only(13), COUNT);
  for (const [f, i] of first) { f.cast = i; f.held = true; }
  const later = castFans(fans, 10, all, COUNT);
  assert.equal(later.size, 10);
  for (const f of first.keys()) assert.equal(later.get(f), 13, 'fan ' + f.id + ' changed body in view');
  for (const [f, i] of later) if (!first.has(f)) assert.equal(i, f.own);
});

test('the bodies go to the nearest fans, and never past the cap or the ring', () => {
  const fans = row(40, 1.5);
  for (const max of [0, 4, 10]) {
    const cast = castFans(fans, max, all, COUNT);
    assert.equal(cast.size, max);
    assert.deepEqual([...cast.keys()].map(f => f.id), fans.slice(0, max).map(f => f.id));
  }
  const far = row(10, 3, NEAR_M + .5);
  assert.equal(castFans(far, 10, all, COUNT).size, 0);
});

test('a fan with a body keeps it until another is clearly nearer, and out to the keep ring', () => {
  const held = { id: 'held', distance: 20, own: 0, held: true }, comer = { id: 'comer', distance: 20 - HOLD_M + .5, own: 1, held: false };
  assert.deepEqual([...castFans([comer, held], 1, all, COUNT).keys()], [held]);
  comer.distance = 20 - HOLD_M - .5;
  assert.deepEqual([...castFans([comer, held], 1, all, COUNT).keys()], [comer]);
  // Past the near ring a held body stays; a new one does not start.
  const edge = { id: 'edge', distance: (NEAR_M + KEEP_M) / 2, own: 2, held: true }, fresh = { ...edge, id: 'fresh', held: false };
  assert.equal(castFans([edge], 10, all, COUNT).size, 1);
  assert.equal(castFans([fresh], 10, all, COUNT).size, 0);
  edge.distance = KEEP_M + .1;
  assert.equal(castFans([edge], 10, all, COUNT).size, 0);
});

test('a borrowed outfit that the near fans already wear twice passes the body to the next fan out who can wear one', () => {
  const fans = row(6);
  // Only outfit 4 is loaded: fans 0 and 1 borrow it, fans 2 and 3 may not make three, fan 4 owns it.
  const cast = castFans(fans, 3, only(4), COUNT);
  assert.deepEqual([...cast.keys()].map(f => f.id).sort(), [0, 1, 4]);
  assert.equal(castFans(fans.slice(0, 4), 3, only(4), COUNT).size, TWINS);
});
