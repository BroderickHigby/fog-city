// LC_ALL=C node --test waterfront/street-life/keep-out.spec-node.mjs
// Keep-out zones for kerb-parked cars: the lookup by cell gives the scan's answer for any zones and any point.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inZone, keepOutLookup, KEEP_OUT } from './keep-out.mjs';

/** A small seeded generator (mulberry32): the same zones and points every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const scan = (zones) => (c) => zones.some((k) => inZone(c, k));

test('no zones: nothing is kept out', () => {
  const kept = keepOutLookup();
  assert.equal(kept.size, 0);
  assert.equal(kept({ x: 0, z: 0 }), false);
  assert.equal(keepOutLookup([])({ x: 12, z: -40 }), false);
});

test('a point is inside a zone strictly within its radius', () => {
  const kept = keepOutLookup([{ x: 10, z: -20, r: 5 }]);
  assert.equal(kept.size, 1);
  assert.equal(kept({ x: 10, z: -20 }), true);
  assert.equal(kept({ x: 14.99, z: -20 }), true);
  assert.equal(kept({ x: 15, z: -20 }), false, 'on the circle is outside');
  assert.equal(kept({ x: 13.6, z: -16.4 }), false, 'inside the bounding square, outside the circle');
  assert.equal(kept({ x: 13.5, z: -16.5 }), true);
});

test('zones that are no circle are dropped, and the caller\'s list is copied', () => {
  const zones = [{ x: 0, z: 0, r: 4 }, { x: NaN, z: 0, r: 4 }, { x: 0, z: 0, r: 0 }, { x: 50, z: 50, r: -3 }, null, { x: 9, r: 2 }];
  const kept = keepOutLookup(zones);
  assert.equal(kept.size, 1);
  zones[0].x = 1000;
  assert.equal(kept({ x: 1, z: 1 }), true, 'a later change to the caller\'s zone does not move it');
});

test('by cell or by scan, the answer is the same: random zones and points, both sides of zero', () => {
  for (const [seed, count, span, maxR] of [[1, 25, 300, 20], [2, 400, 2500, 14], [3, 60, 80, 70], [4, 900, 600, 9], [5, 30, 4000, 200]]) {
    const r = rng(seed);
    const zones = Array.from({ length: count }, () => ({ x: (r() - .5) * span, z: (r() - .5) * span, r: .5 + r() * maxR }));
    assert.ok(count > KEEP_OUT.scanUpTo, 'these sets are looked up by cell');
    const kept = keepOutLookup(zones), plain = scan(zones);
    let inside = 0;
    for (let i = 0; i < 4000; i++) {
      // (half the points anywhere, half close to a zone's edge, where a cell mistake would show)
      let c;
      if (i % 2) c = { x: (r() - .5) * span * 1.2, z: (r() - .5) * span * 1.2 };
      else { const k = zones[Math.floor(r() * count)], a = r() * Math.PI * 2, d = k.r * (.9 + r() * .2); c = { x: k.x + Math.sin(a) * d, z: k.z + Math.cos(a) * d }; }
      const want = plain(c);
      assert.equal(kept(c), want, `seed ${seed}: ${c.x.toFixed(3)},${c.z.toFixed(3)}`);
      inside += want ? 1 : 0;
    }
    assert.ok(inside > 200 && inside < 3990, `seed ${seed}: the points test both answers (${inside} inside)`);
  }
});

test('a zone that spans many cells is found from every one of them, and on cell lines', () => {
  const cell = KEEP_OUT.cell;
  // (26 small far zones push the set past the scan, then one wide zone across nine cells, centred on a cell corner)
  const far = Array.from({ length: 26 }, (_, i) => ({ x: 5000 + i * 40, z: 5000, r: 3 }));
  const kept = keepOutLookup([...far, { x: 0, z: 0, r: cell * 1.4 }]);
  for (let x = -cell * 1.5; x <= cell * 1.5; x += cell / 4) for (let z = -cell * 1.5; z <= cell * 1.5; z += cell / 4) {
    assert.equal(kept({ x, z }), Math.hypot(x, z) < cell * 1.4, x + ',' + z);
  }
  assert.equal(kept({ x: -cell, z: -1e-9 }), true);
  assert.equal(kept({ x: 5000, z: 5002.9 }), true);
  assert.equal(kept({ x: 5020, z: 5000 }), false, 'between two far zones');
});

test('the cell size and the scan limit can be set, and do not change the answer', () => {
  const r = rng(9), zones = Array.from({ length: 80 }, () => ({ x: (r() - .5) * 400, z: (r() - .5) * 400, r: 2 + r() * 30 }));
  const plain = scan(zones), lookups = [keepOutLookup(zones, { cell: 5 }), keepOutLookup(zones, { cell: 500 }), keepOutLookup(zones, { scanUpTo: 1000 }), keepOutLookup(zones, { scanUpTo: 0 })];
  for (let i = 0; i < 2000; i++) {
    const c = { x: (r() - .5) * 500, z: (r() - .5) * 500 }, want = plain(c);
    for (const kept of lookups) assert.equal(kept(c), want);
  }
});
