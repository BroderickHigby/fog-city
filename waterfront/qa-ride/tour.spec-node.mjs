// The QA ride's route: every drivable street once as a first pass, nothing missing, little
// repeated driving. Synthetic graphs for the method, then the stored tour on the game's roads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planTour, encodeSteps, decodeStep, drivableEdge, polylineLength } from './tour-plan.mjs';
import { buildRidePath, sampleAt, placeAt, nearestS, nextStreetS, stations, rideLengths, districtStart } from './ride-path.mjs';

/** A grid of n x n junctions 100 m apart, named streets, plus a dead end, a freeway and a path. */
function grid(n = 4) {
  const nodes = [], edges = [];
  const id = (i, j) => `n${i}_${j}`;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) nodes.push({ id: id(i, j), x: i * 100, z: j * 100 });
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i + 1 < n) edges.push({ id: `h${i}_${j}`, a: id(i, j), b: id(i + 1, j), kind: 'residential', name: `${j} St`, widthM: 10, points: [[i * 100, j * 100], [(i + 1) * 100, j * 100]] });
    if (j + 1 < n) edges.push({ id: `v${i}_${j}`, a: id(i, j), b: id(i, j + 1), kind: 'residential', name: `${i} Ave`, widthM: 10, points: [[i * 100, j * 100], [i * 100, (j + 1) * 100]] });
  }
  nodes.push({ id: 'dead', x: -60, z: 0 });
  edges.push({ id: 'deadend', a: 'n0_0', b: 'dead', kind: 'residential', name: 'Short Ct', widthM: 8, points: [[0, 0], [-60, 0]] });
  edges.push({ id: 'fwy', a: 'n0_0', b: `n${n - 1}_${n - 1}`, kind: 'freeway', gradeSeparated: true, name: 'I-80', points: [[0, 0], [(n - 1) * 100, (n - 1) * 100]] });
  edges.push({ id: 'walk', a: 'n1_1', b: 'n2_2', kind: 'other', pedestrian: true, name: 'Path', points: [[100, 100], [200, 200]] });
  // a separate island of two streets (another piece of the same district)
  nodes.push({ id: 'i1', x: 2000, z: 0 }, { id: 'i2', x: 2100, z: 0 }, { id: 'i3', x: 2100, z: 100 });
  edges.push({ id: 'isl1', a: 'i1', b: 'i2', kind: 'residential', name: 'Island St', points: [[2000, 0], [2100, 0]] });
  edges.push({ id: 'isl2', a: 'i2', b: 'i3', kind: 'residential', name: 'Island Ave', points: [[2100, 0], [2100, 100]] });
  const box = [[-1000, -1000], [3000, -1000], [3000, 1000], [-1000, 1000]];
  const districts = [{ id: 'financial-district-south-beach', name: 'Test', bbox: [-1000, -1000, 3000, 1000], polygons: [[box]] }];
  return { roads: { nodes, edges }, districts };
}

test('a synthetic city: every drivable street exactly once as a first pass, freeways and paths left out', () => {
  const { roads, districts } = grid(4);
  const plan = planTour(roads, districts);
  const firsts = plan.districts.flatMap((d) => d.steps).filter((s) => s.edge && !s.repeat).map((s) => s.edge);
  const drivable = roads.edges.filter(drivableEdge).map((e) => e.id);
  assert.deepEqual([...firsts].sort(), [...drivable].sort());
  assert.equal(new Set(firsts).size, firsts.length);
  assert.ok(!firsts.includes('fwy') && !firsts.includes('walk'));
  assert.equal(plan.stats.missing.length, 0);
  // A 4 x 4 grid has 8 odd junctions; the repeats stay well under half of the driving.
  assert.ok(plan.stats.repeatShare < 0.35, `repeat share ${plan.stats.repeatShare}`);
  // The island is far away: reached by a cut, not by driving.
  assert.ok(plan.districts[0].steps.some((s) => s.jump));
});

test('the tour is a continuous trail: each step starts where the last one ended, or after a cut', () => {
  const { roads, districts } = grid(5);
  const plan = planTour(roads, districts);
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  let at = null;
  for (const s of plan.districts[0].steps) {
    if (s.jump) { at = s.jump; continue; }
    const e = byId.get(s.edge), from = s.forward ? e.a : e.b, to = s.forward ? e.b : e.a;
    if (at !== null) assert.equal(from, at, `step ${s.edge} starts at ${from}, the ride is at ${at}`);
    at = to;
  }
});

test('compact steps decode to the same steps', () => {
  const steps = [{ edge: 'c1', forward: true, repeat: false }, { edge: 'c2', forward: false, repeat: false }, { edge: 'c3', forward: true, repeat: true }, { edge: 'c4', forward: false, repeat: true }, { jump: 'n9' }];
  assert.deepEqual(encodeSteps(steps).map(decodeStep), steps);
});

test('the ride path: positions, places, stations and lookups', () => {
  const { roads, districts } = grid(4);
  const plan = planTour(roads, districts);
  const tour = { districts: plan.districts.map((d) => ({ id: d.id, name: d.name, steps: encodeSteps(d.steps) })) };
  const path = buildRidePath(tour, roads);
  assert.equal(path.missing.length, 0);
  assert.equal(path.uncovered.length, 0);
  const L = rideLengths(path);
  const drivable = roads.edges.filter(drivableEdge).reduce((n, e) => n + polylineLength(e.points), 0);
  assert.ok(Math.abs(L.street - drivable) < 1e-6, `street ${L.street} vs ${drivable}`);
  assert.ok(Math.abs(L.street + L.repeat - path.total) < 1e-6);
  const mid = sampleAt(path, 50);
  assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.heading));
  const p = placeAt(path, 50);
  assert.equal(p.district, 'financial-district-south-beach');
  assert.ok(p.street.length > 0 && p.streets === path.streets);
  // stations every 40 m: about street length / 40, all on first-pass streets
  const st = stations(path, null, 40);
  assert.ok(st.length >= Math.floor(L.street / 40) - 1 && st.length <= Math.ceil(L.street / 40) + path.streets, `${st.length} stations`);
  for (const x of st) assert.equal(path.steps[x.step].repeat, false);
  // nearest ride metre to a point on a street lands on that street
  const s = nearestS(path, 150, 2);
  assert.equal(sampleAt(path, s).step.name, '0 St');
  assert.ok(nextStreetS(path, 0) > 0);
  assert.equal(districtStart(path, 'financial-district-south-beach'), 0);
});

test('the stored tour covers every drivable street of the game exactly once (rerun scripts/qa/waterfront/qa-ride-tour.mjs after a road change)', async () => {
  const { gameRoads, roadsKey } = await import('../../scripts/qa/waterfront/qa-ride-tour.mjs');
  const { roads } = await gameRoads();
  const tour = JSON.parse(readFileSync(new URL('./tour.json', import.meta.url), 'utf8'));
  assert.equal(tour.roadsKey, roadsKey(roads), 'tour.json is stale: run node scripts/qa/waterfront/qa-ride-tour.mjs');
  const path = buildRidePath(tour, roads);
  assert.deepEqual(path.missing, []);
  assert.deepEqual(path.uncovered, []);
  const firsts = path.steps.filter((s) => s.edge && !s.repeat).map((s) => s.edge);
  assert.equal(new Set(firsts).size, firsts.length, 'a street is a first pass twice');
  assert.equal(firsts.length, roads.edges.filter(drivableEdge).length);
  const L = rideLengths(path);
  const share = L.repeat / (L.street + L.repeat);
  assert.ok(share < 0.15, `repeated share ${share.toFixed(3)}`);
  assert.equal(path.districts.length, 41);
  console.log(`tour: ${firsts.length} streets, ${(L.street / 1000).toFixed(1)} km street + ${(L.repeat / 1000).toFixed(1)} km repeat (${(share * 100).toFixed(1)} %), ${L.jumps} cuts, ${((L.street + L.repeat) / 25 / 3600).toFixed(1)} h at 25 m/s`);
});
