// The streets as packed numbers (street-pieces.mjs): the lists that ask which street is near a point give what a walk over all streets gives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { squareAt } from '../src/sim/number-grid.ts';
import { streetGapFn } from './marina-landmarks/streets.mjs';
import { openGround } from './street-fixes/sidewalk-back.mjs';
import { insideAnotherRoad, pointGrid, roadIndex } from './street-life/plan.mjs';
import { streetGrid, streetPieces } from './street-pieces.mjs';
import { roadDistance } from './wet-pavement/road-distance.js';

const roads = JSON.parse(readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
const dice = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('the pieces stand in the order of the streets, each from its first point to its last', () => {
  const edges = [{ points: [[1, 2], [3, 4], [5, 6]] }, { points: [[7, 8]] }, {}, { points: [[9, 10], [11, 12]] }];
  const { count, edge, ax, az, bx, bz } = streetPieces(edges);
  assert.equal(count, 3);
  assert.deepEqual([...edge], [0, 0, 3]);
  assert.deepEqual([0, 1, 2].map((k) => [ax[k], az[k], bx[k], bz[k]]), [[1, 2, 3, 4], [3, 4, 5, 6], [9, 10, 11, 12]]);
  assert.equal(streetPieces(edges), streetPieces(edges), 'made once for each list of streets');
  assert.notEqual(streetPieces(edges), streetPieces([...edges]));
});

test('a list has the streets that it wants, as wide as it wants them', () => {
  const edges = [{ points: [[0, 0], [100, 0]] }, { points: [[0, 50], [100, 50]] }], { grid } = streetGrid(edges, 20, (e, i) => i ? null : 15);
  const at = (x, z) => { const s = squareAt(grid, x, z); return [...grid.items.subarray(grid.starts[s], grid.starts[s + 1])]; };
  assert.deepEqual(at(50, 10), [0]);
  assert.deepEqual(at(50, 21), []);
  assert.deepEqual(at(50, -14), [0]);
  assert.deepEqual(at(50, 50), []);
});

test('the lists over the whole city answer like a walk over every street', () => {
  const pieces = streetPieces(roads.edges), next = dice(3);
  assert.ok(pieces.count > 35000, String(pieces.count));
  const gap = streetGapFn(roads), index = roadIndex(roads), open = openGround(roads), way = roadDistance(roads, 40);
  let near = 0;
  for (let n = 0; n < 160; n++) {
    const p = roads.edges[Math.floor(next() * roads.edges.length)].points[0], x = p[0] + (next() - 0.5) * 60, z = p[1] + (next() - 0.5) * 60;
    let least = Infinity, half = Infinity, inside = false, free = true;
    for (let k = 0; k < pieces.count; k++) {
      const { ax, az, bx, bz } = pieces, e = roads.edges[pieces.edge[k]], dx = bx[k] - ax[k], dz = bz[k] - az[k], l = dx * dx + dz * dz;
      const t = l ? Math.max(0, Math.min(1, ((x - ax[k]) * dx + (z - az[k]) * dz) / l)) : 0, d = Math.hypot(x - ax[k] - dx * t, z - az[k] - dz * t);
      least = Math.min(least, d - e.widthM / 2);
      half = Math.min(half, d - Math.max(1.5, e.widthM / 2));
      if (l >= 0.01 && e.kind !== 'freeway' && e.kind !== 'ramp' && e.widthM / 2 - d > 1) inside = true;
      if (d < e.widthM / 2 + 1) free = false;
    }
    if (least < 60) assert.ok(Math.abs(gap(x, z) - least) < 1e-9, `${x}, ${z}: ${gap(x, z)} and ${least}`);
    assert.ok(half > 40 ? way(x, z) === Infinity : Math.abs(way(x, z) - Math.max(0, half)) < 1e-9);
    assert.equal(insideAnotherRoad(index, -1, x, z, 1), inside);
    assert.equal(open(x, z), free);
    if (inside) near++;
  }
  assert.ok(near > 30, String(near));
});

test('points near a place: the size of the squares changes no answer', () => {
  const next = dice(9), points = Array.from({ length: 3000 }, () => [next() * 1000 - 700, next() * 1000 - 200]), wide = pointGrid(points, 100), fine = pointGrid(points);
  let yes = 0;
  for (let n = 0; n < 4000; n++) {
    const x = next() * 1100 - 750, z = next() * 1100 - 250, r = next() * 14, all = points.some((p) => Math.hypot(p[0] - x, p[1] - z) < r);
    assert.equal(wide.near(x, z, r), all); assert.equal(fine.near(x, z, r), all);
    if (all) yes++;
  }
  assert.ok(yes > 300 && yes < 3700, String(yes));
  assert.ok(pointGrid([[0, 0, 5]]).near(6, 0, 1.5), 'a point with a radius of its own');
  assert.ok(!pointGrid([]).near(0, 0, 9));
});
