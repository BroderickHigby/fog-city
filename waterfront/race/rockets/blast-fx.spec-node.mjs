// The fun of an explosion (blast-fx.mjs, issue 713): pieces, the ring, the flash and the follow-up pops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLAST_FX, seeded, piecesOf, stepPiece, ringAt, flashAt, popsAfter } from './blast-fx.mjs';

test('an exploding car throws 2 wheels and its panels, which land within 18 m, never under the road, and are gone in 6 s', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rand = seeded(seed), p = { x: 10, y: 2, z: -5, heading: 0 };
    let list = piecesOf(p, rand);
    assert.ok(list.filter((q) => q.kind === 'wheel').length >= 2);
    assert.ok(list.filter((q) => q.kind === 'panel').length >= 4);
    const ground = (x) => 2 + x * .02; // (a gentle slope)
    let landed = 0;
    for (let t = 0; t < 6.01 && list.length; t += 1 / 60) {
      list = list.map((q) => stepPiece(q, 1 / 60, ground)).filter(Boolean);
      for (const q of list) {
        assert.ok(q.y >= ground(q.x, q.z) - 1e-9, 'never under the road');
        assert.ok(Math.hypot(q.x - p.x, q.z - p.z) <= BLAST_FX.reach, 'never farther than the reach');
        if (q.rest > 0) landed++;
      }
    }
    assert.equal(list.length, 0, 'all gone within 6 s');
    assert.ok(landed > 0, 'they come to rest on the road');
  }
});

test('a short pool still throws the wheels first', () => {
  assert.deepEqual(piecesOf({ x: 0, y: 0, z: 0 }, seeded(3), 3).map((q) => q.kind), ['wheel', 'wheel', 'panel']);
});

test('the ring runs out past the fireball, about 24 m across, in 0.6 s, then is gone', () => {
  assert.ok(ringAt(0).radius < .5);
  assert.ok(ringAt(.2).radius > 7.5 && ringAt(.2).alpha > .4, 'out past the fireball while still bright');
  assert.ok(ringAt(.59).radius > 11.5 && ringAt(.59).alpha < .05);
  assert.equal(ringAt(.6), null);
});

test('the flash: stronger the nearer, nothing past 45 m, over in under a quarter second', () => {
  assert.ok(flashAt(5, 0) > flashAt(30, 0));
  assert.equal(flashAt(46, 0), 0);
  assert.equal(flashAt(5, .25), 0);
  assert.ok(flashAt(0, 0) <= BLAST_FX.flash.most);
});

test('2 or 3 follow-up pops, between 0.25 s and 1.2 s after the explosion', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 50; seed++) {
    const pops = popsAfter({ x: 0, y: 0, z: 0 }, seeded(seed));
    seen.add(pops.length);
    assert.ok(pops.length >= 2 && pops.length <= 3);
    for (const q of pops) assert.ok(q.at >= .25 && q.at <= 1.2);
  }
  assert.deepEqual([...seen].sort(), [2, 3]);
});

test('a piece over a place with no ground known lands at the car level', () => {
  let q = piecesOf({ x: 0, y: 3, z: 0 }, seeded(5), 1)[0];
  for (let i = 0; i < 120; i++) q = stepPiece(q, 1 / 60, () => NaN) ?? q;
  assert.ok(q.y >= 3 - 1e-9);
});
