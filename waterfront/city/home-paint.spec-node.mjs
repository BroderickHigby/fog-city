// Home streets have clear house colors by district; downtown and its neighbors keep the city's own paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { parcelFinish } from '../../src/render/facade-finish.ts';
import { homePaint, HOME_TALLEST_M, NORTH, SOUTH, WEST } from '../../src/render/home-paint.ts';
import { srgb } from '../../src/render/tile-geometry.ts';

const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
const homes = pack.tiles.flatMap((t) => t.buildings).filter((b) => b.topY - b.baseY > 5 && b.topY - b.baseY < HOME_TALLEST_M).map((b) => ({ id: b.id, height: b.topY - b.baseY,
  x: b.footprint.reduce((s, p) => s + p[0], 0) / b.footprint.length, z: b.footprint.reduce((s, p) => s + p[1], 0) / b.footprint.length }));
const GRAY = [0.5, 0.5, 0.5], paint = (b, place = b) => parcelFinish(b.id, 3, GRAY, place).wall;
/** How clear the color of a wall is: 0 gray, 1 pure. Beige and cream stay under 0.56. */
const clear = ([r, g, b]) => { const top = Math.max(r, g, b); return (top - Math.min(r, g, b)) / top > 0.62 || g >= r || r / g > 1.45; };
const box = (x0, x1, z0, z1) => homes.filter((b) => b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1);
const AREAS = {
  Sunset: [box(-9900, -6300, 3500, 7000), 0.35, 0.55], Richmond: [box(-9900, -5400, 1000, 2300), 0.35, 0.55],
  Marina: [box(-4700, -2700, -1300, -300), 0.3, 0.5], 'Russian Hill': [box(-2600, -1400, -1200, 0), 0.3, 0.5],
  Mission: [box(-2500, -1300, 3300, 5200), 0.4, 0.6], Castro: [box(-3900, -3000, 3000, 4300), 0.4, 0.6],
  'Bernal Heights': [box(-2500, -900, 5600, 6600), 0.4, 0.6], Excelsior: [box(-4300, -2200, 7300, 9200), 0.4, 0.6],
};

for (const [name, [list, least, most]] of Object.entries(AREAS)) test(`${name}: many homes have a clear color, the others stay cream, white, beige or gray`, () => {
  assert.ok(list.length > 500, `${list.length} homes`);
  const share = list.filter((b) => clear(paint(b))).length / list.length;
  assert.ok(share >= least && share <= most, share.toFixed(2));
});

test('no more than 8 of 100 next-door pairs match', () => {
  for (const [name, [list]] of Object.entries(AREAS)) {
    let pairs = 0, same = 0;
    const some = list.slice(0, 1500);
    for (const a of some) {
      let next = null, best = 14;
      for (const b of some) if (b !== a) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < best) { best = d; next = b; } }
      if (next) { pairs++; same += paint(a).every((v, i) => Math.abs(v - paint(next)[i]) < 1e-6) ? 1 : 0; }
    }
    assert.ok(pairs > 300 && same / pairs <= 0.08, `${name}: ${same} of ${pairs}`);
  }
});

test('other districts, taller blocks and shops keep the city\'s paint', () => {
  const middle = box(-4500, 500, 750, 1900);
  assert.ok(middle.length > 1000, String(middle.length));
  for (const b of middle) assert.deepEqual(paint(b), paint(b, null));
  const home = AREAS.Sunset[0][0];
  assert.deepEqual(paint(home, { ...home, height: 30 }), paint(home, null));
  for (const family of [0, 1, 2, 4]) assert.deepEqual(parcelFinish(home.id, family, GRAY, home), parcelFinish(home.id, family, GRAY));
});

test('no toy colors: none is bright and pure at the same time, and no two entries are the same', () => {
  for (const list of [WEST, SOUTH, NORTH]) {
    assert.equal(new Set(list).size, list.length);
    for (const hex of list) { const c = srgb(hex), top = Math.max(...c); assert.ok(top < 0.96 && (top - Math.min(...c)) * top < 0.8, hex.toString(16)); }
  }
  assert.equal(homePaint(-1200, 1200), null);
  assert.equal(homePaint(-600, 0), null);
  assert.equal(homePaint(-4800, -400), null, 'the Presidio');
  assert.equal(homePaint(-3500, -600), NORTH);
  assert.equal(homePaint(-8000, 5000), WEST);
  assert.equal(homePaint(-2000, 4000), SOUTH);
});
