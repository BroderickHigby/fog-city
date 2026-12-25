import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { CURB_HEIGHT, curbSample, curbSegment, curbGround } from '../curbs.mjs';
import { makePath } from '../../src/sim/roads.ts';
import { createSidewalkBacks, openGround } from './sidewalk-back.mjs';
import { CURB_CLEAR_M, HALF_M, MIN_HALF_M, wellAt } from './tree-wells.mjs';

const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const roads = JSON.parse(data('roads.json'));
const { world } = prepareWorld(data('world.colliders.bin'), roads, JSON.parse(data('boundary.json')));
const layer = createSidewalkBacks(world, openGround(roads)), ground = curbGround(world);
for (const e of roads.edges.filter((r) => ['Haight St', 'Page St', 'Clement St', 'Irving St'].includes(r.name))) {
  const path = makePath(e.points.map((p) => p[0]), e.points.map((p) => p[1])), segs = [];
  for (const side of [-1, 1]) for (let s = 8; s + 2.5 < path.len - 8; s += 2.5) {
    const seg = curbSegment(curbSample(path, s, side, e.widthM / 2, ground, e.name), curbSample(path, s + 2.5, side, e.widthM / 2, ground, e.name));
    if (seg) segs.push(seg);
  }
  layer.add(segs);
}
const trees = JSON.parse(data('street-trees.json')).trees.filter(([, x, z]) => layer.paving(x, z));

test('most street trees on a sidewalk get a square of soil', () => {
  const wells = trees.map(([, x, z]) => wellAt(layer.paving, x, z));
  assert.ok(trees.length > 100, `${trees.length} trees`);
  const share = wells.filter(Boolean).length / trees.length;
  console.log(`${wells.filter(Boolean).length} of ${trees.length} trees`);
  assert.ok(share > 0.7, `${share}`);
});

test('a well lies on the paving, clear of the curb stone, and is nowhere under it or floating', () => {
  for (const [, x, z] of trees) {
    const well = wellAt(layer.paving, x, z);
    if (!well) continue;
    assert.ok(well.half >= MIN_HALF_M && well.half <= HALF_M);
    assert.equal(well.points.length, 12);
    for (const p of well.points) {
      const at = layer.paving(p.x, p.z), lift = p.y - at.y;
      assert.ok(lift > 0.005 && lift < 0.07, `lift ${lift}`);
      assert.ok(at.out > CURB_CLEAR_M - 0.05, `${at.out} m from the curb line`);
    }
    // between the corners too: the paving must not come up through the soil
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      const i = r * 3 + c, q = [i, i + 1, i + 3, i + 4].map((k) => well.points[k]), mid = (k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4;
      assert.ok(mid('y') > layer.paving(mid('x'), mid('z')).y - 0.002);
    }
  }
});

test('the paving height agrees with the strip and with the shoes behind it', () => {
  let strip = 0, back = 0;
  for (const [, x, z] of trees) {
    const at = layer.paving(x, z), { seg } = at;
    if (at.out < seg.width) { strip++; assert.ok(Math.abs(at.y - CURB_HEIGHT - (seg.a.y + seg.b.y) / 2) < 0.6); }
    else { back++; assert.ok(Math.abs(at.y - layer.height(x, z)) < 0.05); }
  }
  assert.ok(strip + back === trees.length);
});
