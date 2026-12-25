import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { circleBlocked, groundWater, meshGroundHeight } from '../../src/sim/world.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { nearestOnLine } from '../ggp-ground/site.mjs';
import { bushOf, bushesNear, holds } from '../golden-gate-park/undergrowth.mjs';
import { hasLandsEnd, landsEndProps, landsEndTrees } from './forest.mjs';
import { GOLF, MUSEUM, SCRUB_FRAME, CENTER, HALF, inside } from './plan.mjs';

const file = (n) => readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)), json = (n) => JSON.parse(file(n));
const { world, roads } = prepareWorld(file('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const near = roads.edges.filter((e) => e.points.some(([x, z]) => x > -10700 && x < -8600 && z > 600 && z < 1800));
const street = (x, z) => Math.min(...near.map((e) => nearestOnLine(x, z, e.points).d - roadHalfWidth(e)));
const trees = landsEndTrees(), scrub = new Uint8Array(readFileSync(new URL('./scrub.bin', import.meta.url)));

test('a wood on the coast side and rows on the golf course', () => {
  const golf = trees.filter((t) => inside(GOLF, t.x, t.z)).length;
  assert.ok(trees.length - golf > 1500, `${trees.length - golf} in the wood`);
  assert.ok(golf > 150 && golf < 900, `${golf} on the golf course`);
  assert.ok(trees.filter((t) => t.species === 'cypress').length > trees.length * 0.4);
});

test('no tree on a road, a sidewalk, in a house, in the sea or on the ground of the museum', () => {
  for (const t of trees) {
    const at = `${t.x.toFixed(0)}, ${t.z.toFixed(0)}`;
    assert.ok(street(t.x, t.z) > 5.4, 'at a road: ' + at); assert.ok(!circleBlocked(world, t.x, t.z, 4), 'in a house: ' + at);
    assert.ok(!groundWater(world, t.x, t.z) && meshGroundHeight(world, t.x, t.z) > 10, 'in the sea: ' + at);
    assert.ok(Math.hypot(t.x - MUSEUM.x, t.z - MUSEUM.z) > MUSEUM.r - 1); assert.ok(Math.abs(t.x - CENTER[0]) < HALF[0] && Math.abs(t.z - CENTER[1]) < HALF[1]);
  }
});

test('the scrub keeps off the road and fits its draws', () => {
  let all = 0, most = 0;
  for (let k = 0; k < SCRUB_FRAME.rows; k++) for (let i = 0; i < SCRUB_FRAME.columns; i++) if (holds(scrub, i, k, SCRUB_FRAME)) { const b = bushOf(i, k, SCRUB_FRAME); all++; if (all % 9 === 0) assert.ok(street(b.x, b.z) > b.wide + 3.5); }
  for (let x = -10400; x < -8800; x += 80) for (let z = 800; z < 1560; z += 80) { let n = 0; bushesNear(scrub, x, z, 180, (i, k) => { const b = bushOf(i, k, SCRUB_FRAME); if (Math.hypot(b.x - x, b.z - z) < 180) n++; }, SCRUB_FRAME); most = Math.max(most, n); }
  assert.ok(all > 5000, String(all)); assert.ok(most < 3200, String(most)); assert.ok(scrub.length < 100000);
});

test('the trunks stop a car; none at Low', () => {
  assert.equal(landsEndProps().length, trees.length); assert.equal(new Set(trees.map((t) => t.id)).size, trees.length);
  assert.ok(hasLandsEnd('')); assert.ok(!hasLandsEnd('?quality=low')); assert.ok(!hasLandsEnd('?landsEnd=0'));
});
