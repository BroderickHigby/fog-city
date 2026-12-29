import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createBikeShareLayer } from './bike-share-layer.js';
import { planBikeStations, stationSize, BIKE_SHARE_RULES as R, STATION_LENGTH_M } from './bike-share-placements.mjs';

// Strips shaped like curbs.mjs curbSample/curbSegment output, on a straight street (as in street-furniture-plan.spec-node.mjs).
function strips(edge, from, to, { half = 6, side = 1, width = 2.35, s0 = 8, s1, step = 2.5, skip = () => false, y = 3, grade = 0 } = {}) {
  const dx = to[0] - from[0], dz = to[1] - from[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const nx = -uz * side, nz = ux * side, end = s1 ?? len - 8, out = [];
  const point = (s) => ({ x: from[0] + ux * s + nx * half, z: from[1] + uz * s + nz * half, nx, nz, width, s, y: y + grade * s, outerY: y + grade * s + 0.02 });
  for (let s = s0; s < end; s += step) {
    if (skip(s)) continue;
    const a = point(s), b = point(Math.min(s + step, end));
    const sx = b.x - a.x, sz = b.z - a.z;
    out.push({ a, b, dx: sx, dz: sz, len: Math.hypot(sx, sz), width, edge, side });
  }
  return out;
}
const street = (opts = {}) => [...strips('e1', [0, 0], [200, 0], { side: 1, ...opts }), ...strips('e1', [0, 0], [200, 0], { side: -1, ...opts })];

test('dock count picks the station file', () => {
  assert.equal(stationSize(8), 8); assert.equal(stationSize(11), 12); assert.equal(stationSize(15), 12); assert.equal(stationSize(23), 19);
  const { stations } = planBikeStations(street(), [{ id: 'a', x: 60, z: 9, capacity: 23 }, { id: 'b', x: 140, z: 9, capacity: 9 }]);
  assert.deepEqual(stations.map((s) => s.file), ['bike-station-19', 'bike-station-08']);
});

test('a station lies on the sidewalk along the nearest kerb, rear wheels to the road', () => {
  const { stations } = planBikeStations(street(), [{ id: 'a', x: 100, z: 12, capacity: 12 }]);
  assert.equal(stations.length, 1);
  const st = stations[0];
  // The +z side strip starts at the kerb z = 6 and runs back to z = 8.35; the plate is 2.10 deep.
  assert.ok(Math.abs(st.z - (6 + R.kerbGapM + R.depthM / 2)) < 1e-6, 'centre across the strip');
  assert.ok(st.z - R.depthM / 2 >= 6 && st.z + R.depthM / 2 <= 8.35, 'whole plate on the stone');
  assert.ok(Math.abs(st.x - 100) < 1e-6, 'slides along the kerb only');
  // Station local +Z (street side) must point at the roadway (-z here): rotation.y = yaw turns +Z to (sin yaw, cos yaw).
  assert.ok(Math.cos(st.yaw) < -0.999, 'street side faces the road');
  // Local +X runs along the kerb.
  assert.ok(Math.abs(Math.sin(st.yaw)) < 1e-6);
  assert.ok(Math.abs(st.y - (3 + 0.16 + 0.02 * ((R.kerbGapM + R.depthM / 2) / 2.35))) < 1e-6, 'stands on the stone top');
});

test('the other side of the street faces the other way', () => {
  const { stations } = planBikeStations(street(), [{ id: 'a', x: 100, z: -12, capacity: 8 }]);
  assert.equal(stations.length, 1);
  assert.ok(stations[0].z < -6 && Math.cos(stations[0].yaw) > 0.999);
});

test('crosswalk gaps and run ends stay clear; short runs and far stations are skipped', () => {
  const gap = (s) => s > 90 && s < 104;     // a crosswalk mouth cut out of the strips
  const segs = street({ skip: gap });
  const { stations, skipped } = planBikeStations(segs, [{ id: 'a', x: 97, z: 9, capacity: 12 }, { id: 'far', x: 100, z: 60, capacity: 12 }]);
  assert.equal(stations.length, 1);
  const st = stations[0], half = STATION_LENGTH_M[12] / 2;
  const runEnd = Math.max(...segs.filter((g) => g.side === 1 && g.a.s < 90).map((g) => g.b.s));
  const runStart = Math.min(...segs.filter((g) => g.side === 1 && g.a.s > 90).map((g) => g.a.s));
  assert.ok(st.x + half <= runEnd - R.endClearM + 1e-6 || st.x - half >= runStart + R.endClearM - 1e-6, 'footprint clear of the gap');
  assert.equal(skipped.noKerb, 1);
  const short = strips('e2', [0, 0], [30, 0], { side: 1 });
  assert.equal(planBikeStations(short, [{ id: 'b', x: 15, z: 9, capacity: 19 }]).skipped.shortRun, 1);
});

test('two stations never overlap on one run, and input order does not matter', () => {
  const list = [{ id: 'a', x: 100, z: 9, capacity: 12 }, { id: 'b', x: 103, z: 9, capacity: 12 }, { id: 'c', x: 150, z: 9, capacity: 8 }];
  const one = planBikeStations(street(), list), two = planBikeStations(street(), [...list].reverse());
  assert.deepEqual(one.stations.map((s) => s.id), ['a', 'c']);
  assert.equal(one.skipped.overlap, 1);
  assert.deepEqual(one.stations, two.stations);
});

test('narrow strips get nothing; a sloped kerb tilts the station up the hill', () => {
  assert.equal(planBikeStations(street({ width: 1.5 }), [{ id: 'a', x: 100, z: 9, capacity: 8 }]).stations.length, 0);
  const st = planBikeStations(street({ grade: 0.1 }), [{ id: 'a', x: 100, z: 9, capacity: 8 }]).stations[0];
  // Local +X is world (cos yaw, -sin yaw) = (-1, 0) here, so the +X end is downhill: negative tilt.
  assert.ok(Math.abs(st.tilt + Math.atan(0.1)) < 1e-6);
  assert.ok(Math.abs(st.y - (3 + 0.1 * 100 + 0.16 + 0.02 * ((R.kerbGapM + R.depthM / 2) / 2.35))) < 1e-6);
});

test('a median strip (back to back with another) gets no station', () => {
  // A 5 m median at z = 0: kerbs at z = +-2.5 face out to the road, the 2.4 m strips meet back to back.
  const wide = [...strips('m', [0, 0], [200, 0], { half: -2.5, side: 1, width: 2.4 }), ...strips('m', [0, 0], [200, 0], { half: -2.5, side: -1, width: 2.4 })];
  const { stations, skipped } = planBikeStations(wide, [{ id: 'a', x: 100, z: 1, capacity: 8 }]);
  assert.equal(stations.length, 0);
  assert.equal(skipped.median, 1);
  assert.equal(planBikeStations(street(), [{ id: 'a', x: 100, z: 9, capacity: 8 }]).skipped.median, 0, 'a normal street is not a median');
});

/** The layer with the squares of street that the test draws, and one row of docks at x, z. */
async function layer(t, x = 100, z = 12) {
  const { fetch, location } = globalThis;
  globalThis.location = { href: 'http://localhost/' };
  globalThis.fetch = async (url) => ({ ok: String(url).endsWith('stations.json'), json: async () => ({ stations: [{ id: 'a', x, z, capacity: 12 }] }) });
  t.after(() => Object.assign(globalThis, { fetch, location }));
  const drawn = { chunks: [] }, bikes = createBikeShareLayer(new T.Scene(), { stream: { liveChunks: () => drawn.chunks } });
  await new Promise(setImmediate);
  return {
    draw(...chunks) { drawn.chunks = chunks.map(([key, segments = []]) => ({ key, segments })); },
    laidAgain: () => bikes.refresh(),
    // (far enough off that no model is asked for)
    rows() { for (let i = 0; i < 15; i++) bikes.update({ x, z: z - 212 }); return bikes.placed(); },
  };
}

test('a row stands by the curb of a sidewalk that is laid again, without a wait for the next street', async (t) => {
  const { draw, laidAgain, rows } = await layer(t);
  draw(['1,0', street()]);
  const before = rows()[0].z;
  draw(['1,0', street({ half: 7 })]);
  assert.equal(rows()[0].z, before, 'the same squares of street are not planned at every look');
  laidAgain();
  assert.ok(Math.abs(rows()[0].z - before - 1) < 1e-6);
});

test('a row for which the new sidewalk has no room goes, also when its street is drawn again only later', async (t) => {
  const { draw, laidAgain, rows } = await layer(t);
  draw(['1,0', street()]);
  assert.equal(rows().length, 1);
  draw(['1,0']);
  laidAgain();
  assert.equal(rows().length, 0, 'at once where one looks');
  draw(['1,0', street()]);
  laidAgain();
  assert.equal(rows().length, 1);
  draw(['9,9']); // (behind the car)
  assert.equal(rows().length, 1);
  laidAgain();
  assert.equal(rows().length, 1, 'nobody knows yet what the new sidewalk looks like');
  draw(['9,8']);
  assert.equal(rows().length, 1);
  draw(['1,0']);
  assert.equal(rows().length, 0, 'the car has turned round');
});

test('a row stays until all the street it reaches into is drawn, and one planned on the new sidewalk stays while it is near', async (t) => {
  const { draw, laidAgain, rows } = await layer(t, 126); // (its docks reach over the border at x = 128)
  draw(['1,0', street()], ['2,0']);
  assert.equal(rows().length, 1);
  laidAgain();
  assert.equal(rows().length, 1);
  draw(['1,0'], ['2,0'], ['9,9']);
  assert.equal(rows().length, 1, 'planned since: only its curb is not among those drawn');
  laidAgain();
  draw(['1,0']);
  assert.equal(rows().length, 1, 'the other half may have the room');
  draw(['2,0']);
  assert.equal(rows().length, 1);
  draw(['1,0'], ['2,0']);
  assert.equal(rows().length, 0);
});

test('a row waits for the squares that hold its curb too: the curb is in front of the docks and goes on past their ends', async (t) => {
  const there = await layer(t, 100, 64.6), sidewalk = strips('e', [0, 70.6], [200, 70.6], { side: -1 }); // (the curb at z = 64.6, the docks at 63.43)
  there.draw(['1,0'], ['1,1', sidewalk]);
  assert.ok(there.rows()[0].z < 64);
  there.draw(['9,9']); there.laidAgain(); there.draw(['1,0']);
  assert.equal(there.rows().length, 1, 'the square across the border has its curb');
  there.draw(['1,0'], ['1,1', sidewalk]);
  assert.equal(there.rows().length, 1);
  there.laidAgain(); there.draw(['1,0'], ['1,1']);
  assert.equal(there.rows().length, 0);
  for (const x of [119, 128 + 9]) { // (docks from 113.6 to 124.4: the last piece of curb that the row needs lies over the border at x = 128)
    const { draw, laidAgain, rows } = await layer(t, x), [here, next] = x < 128 ? ['1,0', '2,0'] : ['2,0', '1,0'];
    draw([here, street()], [next]);
    assert.equal(rows().length, 1);
    laidAgain(); draw([here]);
    assert.equal(rows().length, 1, 'the piece next door may give it the room');
    draw([here], [next]);
    assert.equal(rows().length, 0);
  }
});

test('a row on a street that runs across the squares asks for those its curb runs through', async (t) => {
  // Docks from (121.7, 121.7) to (129.3, 129.3): squares 1,1 and 2,2. The curb in front of them cuts the corner of 2,1, and never 1,2.
  const { draw, laidAgain, rows } = await layer(t, 125.5, 125.5), u = Math.SQRT1_2, back = 6 + R.kerbGapM + R.depthM / 2;
  const from = [125.5 + u * back - u * 100, 125.5 - u * back - u * 100];
  draw(['1,1', strips('d', from, [from[0] + u * 200, from[1] + u * 200])]);
  const [row] = rows();
  assert.ok(Math.hypot(row.x - 125.5, row.z - 125.5) < 1e-6);
  draw(['1,1'], ['1,2'], ['2,1']);
  laidAgain();
  assert.equal(rows().length, 1);
  draw(['1,1'], ['1,2'], ['2,2']);
  assert.equal(rows().length, 1);
  draw(['1,1'], ['2,1'], ['2,2']);
  assert.equal(rows().length, 0);
});
