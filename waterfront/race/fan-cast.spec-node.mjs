import assert from 'node:assert/strict';
import test from 'node:test';
import { castFans, outfitsToLoad, NEAR_M, KEEP_M, HOLD_M, TWINS } from './fan-cast.mjs';

const COUNT = 14;
const row = (n, step = 2, from = 3) => Array.from({ length: n }, (_, i) => ({ id: i, distance: from + i * step, own: i % COUNT, cast: undefined, held: false }));
const only = (...loaded) => (i) => loaded.includes(i);
const all = () => true;

test('with no outfit loaded nobody is skinned, and every near fan\'s outfit is asked for at once', () => {
  const fans = row(20);
  assert.equal(castFans(fans, 10, () => false, COUNT).size, 0);
  // Fans 0 to 10 stand inside the ring (3 m to 23 m): eleven outfits, nearest first, none held back.
  assert.deepEqual(outfitsToLoad(fans, 10, () => undefined), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  // An outfit that is loading or has failed is not asked for again, and blocks nobody else's.
  const stuck = new Set([0, 1, 2]);
  assert.deepEqual(outfitsToLoad(fans, 10, (i) => (stuck.has(i) ? 'loading' : undefined)), [3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(outfitsToLoad(fans, 10, (i) => (stuck.has(i) ? 'failed' : i < 8 ? 'ready' : undefined)), [8, 9, 10]);
  // Two fans in one outfit ask for it once; a fan past the ring asks for nothing.
  assert.deepEqual(outfitsToLoad([{ distance: 4, own: 5 }, { distance: 6, own: 5 }, { distance: NEAR_M + 1, own: 7 }], 10, () => undefined), [5]);
});

test('the asking stops once the allowed bodies all wear their own outfit, as before', () => {
  const fans = row(40, .5);
  assert.deepEqual(outfitsToLoad(fans, 4, (i) => (i < 4 ? 'ready' : undefined)), []);
  assert.deepEqual(outfitsToLoad(fans, 4, (i) => (i === 1 || i === 3 ? 'ready' : undefined)), [0, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

test('files that come back late and out of order: whichever is first dresses the nearest fans at once', () => {
  const fans = row(20);
  const state = new Map();
  const ask = () => { for (const i of outfitsToLoad(fans, 10, (k) => state.get(k))) state.set(i, 'loading'); };
  const frame = () => {
    ask();
    const cast = castFans(fans, 10, (i) => state.get(i) === 'ready', COUNT);
    for (const f of fans) { f.held = cast.has(f); if (f.held) f.cast = cast.get(f); }
    return cast;
  };
  assert.equal(frame().size, 0);
  // The three nearest fans' files (0, 1, 2) never arrive. The file of the farthest fan in the ring does.
  state.set(10, 'ready');
  let cast = frame();
  assert.deepEqual([...cast.keys()].map(f => f.id).sort((a, b) => a - b), [0, 1, 2, 10]);
  assert.equal(cast.get(fans[0]), 10);
  // Then two more, out of order: all ten bodies, the nearest fans first, nobody already dressed changes.
  state.set(7, 'ready'); state.set(4, 'ready');
  const before = new Map(cast);
  cast = frame();
  assert.equal(cast.size, 10);
  for (const [f, outfit] of before) assert.equal(cast.get(f), outfit);
  assert.deepEqual([...cast.keys()].map(f => f.id).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 10]);
  // Never fewer bodies than the old rule (own outfit only) would show at the same moment.
  const old = fans.filter(f => f.distance < NEAR_M && state.get(f.own) === 'ready').length;
  assert.ok(cast.size >= old);
});

test('one loaded outfit already puts people at the front: the nearest borrow it, never more than three alike', () => {
  const fans = row(20);
  // (outfit 13's own fan stands past the ring)
  const cast = castFans(fans, 10, only(13), COUNT);
  assert.equal(cast.size, TWINS);
  assert.deepEqual([...cast.keys()].map(f => f.id), [0, 1, 2]);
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

test('a borrowed outfit that the near fans already wear three times passes the body to the next fan out who can wear one', () => {
  const fans = row(6);
  // Only outfit 4 is loaded: fans 0, 1 and 2 borrow it, fan 3 may not make four, fan 4 owns it.
  const cast = castFans(fans, 4, only(4), COUNT);
  assert.deepEqual([...cast.keys()].map(f => f.id).sort(), [0, 1, 2, 4]);
  assert.equal(castFans(fans.slice(0, 4), 4, only(4), COUNT).size, TWINS);
});
