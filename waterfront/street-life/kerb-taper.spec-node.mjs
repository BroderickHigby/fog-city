// Kerb cars where a street narrows (plan.mjs KERB_TAPER_M): the outer lane of a wide street that goes on straight
// into a narrower one meets no parked car (playthrough hotspot-east, 2026-12-14: 3rd St at King St).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planKerb, narrowingEnds, laneReach, KERB_TAPER_M } from './plan.mjs';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
const degree = new Map();
for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);

test('3rd St at King St: no kerb car where the four lanes from the south run into three', () => {
  // (c181000: 18 m, two-way, 4 lanes; c180000: 14.7 m, one-way, 3 lanes, from the same node n23799000 at 164, 1928)
  const node = [164, 1928];
  const { cars } = planKerb([100, 1860, 200, 1960], { roads, rules: new Map(), degree, ground: () => 0, buildings: [], cameras: [] });
  const right = cars.filter((c) => c.id.startsWith('c180000R:'));
  assert(right.length > 0, 'the row is there further on');
  for (const c of right) assert(Math.hypot(c.x - node[0], c.z - node[1]) - c.half >= KERB_TAPER_M - 1, `${c.id} stands ${Math.hypot(c.x - node[0], c.z - node[1]).toFixed(1)} m from the junction`);
});

test('a straight run into a narrower street tapers its row; a street of one width does not', () => {
  const edge = (id, a, b, points, more) => ({ id, a, b, points, kind: 'arterial', name: id, ...more });
  const narrowing = { edges: [
    edge('wide', 'n0', 'n1', [[0, 100], [0, 0]], { widthM: 18, lanes: 4, oneway: false }),
    edge('narrow', 'n1', 'n2', [[0, 0], [0, -100]], { widthM: 14.7, lanes: 3, oneway: true }),
  ] };
  const ends = narrowingEnds(narrowing).get('narrow');
  assert(ends && ends.aR > 0, 'traffic from the wide street enters at a, keeping right');
  assert.equal(ends.aL, 0, 'the two-way street has no traffic on the left');
  assert.equal(narrowingEnds(narrowing).get('wide')?.bR ?? 0, 0, 'the one-way narrow street sends nothing back');
  assert(laneReach(narrowing.edges[0]) > 14.7 / 2 - 2.1, 'the outer lane of the wide street reaches into the parking strip');
  const plain = { edges: [
    edge('one', 'n0', 'n1', [[0, 100], [0, 0]], { widthM: 11, lanes: 2, oneway: false }),
    edge('two', 'n1', 'n2', [[0, 0], [0, -100]], { widthM: 11, lanes: 2, oneway: false }),
  ] };
  const planned = (roads) => planKerb([-50, -100, 50, 100], { roads, rules: new Map(), degree: new Map([['n1', 2]]), ground: () => 0, buildings: [], cameras: [] }).cars;
  const cars = planned(plain);
  assert(cars.some((c) => c.id.startsWith('two') && Math.abs(c.z) < KERB_TAPER_M), 'an even street keeps its cars near the node');
  const tapered = planned(narrowing).filter((c) => c.id.startsWith('narrow') && c.x > 0);
  assert(tapered.every((c) => -c.z - c.half >= KERB_TAPER_M - 0.01), JSON.stringify(tapered.map((c) => [c.id, c.z])));
});
