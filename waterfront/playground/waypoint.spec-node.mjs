import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNavigator, progressOn, distanceText } from './waypoint.mjs';
import { toLocal } from '../../src/geo/project.ts';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
const nav = createNavigator(roads);
const at = (lat, lon) => toLocal(lat, lon);
const FERRY = at(37.7954, -122.3937), PALACE = at(37.8029, -122.4484), CITY_HALL = at(37.7793, -122.4192), CONSERVATORY = at(37.7726, -122.4603);

function grid() {
  // a 3 by 3 block grid, 100 m blocks; the middle east-west street is one-way east
  const nodes = [], edges = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) nodes.push({ id: `n${i}${j}`, x: i * 100, z: j * 100 });
  const edge = (a, b, extra = {}) => { const A = nodes.find((n) => n.id === a), B = nodes.find((n) => n.id === b); edges.push({ id: a + b, a, b, kind: 'residential', name: extra.name ?? a + b, points: [[A.x, A.z], [B.x, B.z]], ...extra }); };
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (i < 2) edge(`n${i}${j}`, `n${i + 1}${j}`, j === 1 ? { oneway: true, name: 'One Way' } : {});
    if (j < 2) edge(`n${i}${j}`, `n${i}${j + 1}`);
  }
  return { nodes, edges };
}

test('a waypoint on the same block is a straight run along it', () => {
  const n = createNavigator(grid());
  const r = n.route({ x: 10, z: 2 }, { x: 80, z: -3 });
  assert.ok(Math.abs(r.length - 70) < 0.5);
  assert.deepEqual(r.points[0].map(Math.round), [10, 0]);
  assert.deepEqual(r.points.at(-1).map(Math.round), [80, 0]);
});

test('the way is the shortest along the streets and ends at the picked point', () => {
  const n = createNavigator(grid());
  const r = n.route({ x: 0, z: 30 }, { x: 200, z: 170 });
  assert.ok(Math.abs(r.length - 340) < 1, 'length ' + r.length);
  assert.ok(Math.hypot(r.end.x - 200, r.end.z - 170) < 1);
  for (let i = 1; i < r.points.length; i++) {
    const [ax, az] = r.points[i - 1], [bx, bz] = r.points[i];
    assert.ok(ax === bx || az === bz, 'every leg follows a street');
  }
});

test('a one-way street is not driven against the arrow', () => {
  const n = createNavigator(grid());
  // from the east end of the one-way street to its west end: round the block, not back along it
  const r = n.route({ x: 190, z: 100 }, { x: 10, z: 100 });
  assert.ok(r.length > 300, 'went round: ' + r.length);
  const back = r.points.some(([x, z], i) => i && z === 100 && r.points[i - 1][1] === 100 && x < r.points[i - 1][0] - 20);
  assert.equal(back, false);
});

test('stairs and footpaths carry no route', () => {
  const g = grid();
  for (const e of g.edges) if (e.id === 'n00n10' || e.id === 'n10n20') e.kind = 'stairs';
  const n = createNavigator(g);
  const r = n.route({ x: 0, z: 1 }, { x: 200, z: 1 });
  assert.ok(r.length > 390, 'round by the next street: ' + r.length);
});

test('a point far from every street has no route', () => {
  const n = createNavigator(grid());
  assert.equal(n.route({ x: 0, z: 0 }, { x: 5000, z: 5000 }), null);
});

test('the real city: Ferry Building to the Palace of Fine Arts, City Hall and Golden Gate Park', () => {
  for (const [to, lo, hi] of [[PALACE, 4800, 7500], [CITY_HALL, 2800, 4500], [CONSERVATORY, 6300, 9500]]) {
    const r = nav.route(FERRY, to);
    assert.ok(r, 'a route');
    assert.ok(r.length > lo && r.length < hi, 'length ' + Math.round(r.length));
    assert.ok(Math.hypot(r.end.x - to.x, r.end.z - to.z) < 120, 'ends by the place');
    assert.ok(r.streets.length > 1);
    // no leg leaves the streets: consecutive points are never a block apart in a straight jump over nothing
    for (let i = 1; i < r.points.length; i++) assert.ok(r.cum[i] - r.cum[i - 1] < 900);
  }
});

test('the real city: a route is found fast enough to redo while driving', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) nav.route(FERRY, i % 2 ? CONSERVATORY : PALACE);
  assert.ok((performance.now() - t0) / 20 < 60, 'under 60 ms each');
});

test('progress along the route follows the car and reports how far off it is', () => {
  const r = nav.route(FERRY, CITY_HALL);
  const mid = r.points[Math.floor(r.points.length / 2)];
  const p = progressOn(r, mid[0] + 3, mid[1]);
  assert.ok(p.d < 4);
  assert.ok(Math.abs(p.s - r.cum[Math.floor(r.points.length / 2)]) < 40);
  assert.ok(progressOn(r, mid[0] + 300, mid[1] + 300).d > 60);
});

test('distances read in feet, then miles', () => {
  assert.equal(distanceText(44), '150 ft');
  assert.equal(distanceText(2360), '1.5 mi');
});
