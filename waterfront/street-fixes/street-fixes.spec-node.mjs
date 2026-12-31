// LC_ALL=C node --test waterfront/street-fixes/street-fixes.spec-node.mjs
// The four waterfront street fixes on the shipped SF files: the Ferry Building forecourt edge, the
// sidewalk beside 1800 Montgomery, the Pier 39 crossing paint and the Maritime park entrance sign.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld, prepareStreetDetail } from '../world.mjs';
import { curbGeometry, makeCurbs, CURB_BASE_LIFT, CURB_HEIGHT } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { embarcaderoCorrection } from '../embarcadero/junctions.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { curbRoads } from '../presidio-frontages/site.mjs';
import { stoneTop } from '../streetcar/riders/platforms.mjs';
import { meshGroundHeight, surfaceHeight, ROOF_STEP_M } from '../../src/sim/world.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { createCrowd } from '../promenade/crowd.mjs';
import { createNeighborhoodWalkers } from '../promenade/neighborhood-walks.mjs';
import { AREAS } from '../promenade/places.mjs';
import { Builder } from '../marina-landmarks/geometry.js';
import { parkPaths } from '../hyde-pier/turnaround-site.mjs';
import { walls as hillstoneWalls } from '../businesses/hillstone/site.mjs';
import { finishFerryCurb, FERRY_PAVING, FORECOURT, ferryLocal, createForecourt, apronHeight } from './forecourt.mjs';
import { HILLSTONE_KERB, DATASF_SOUTHBOUND, correctHillstoneKerb, shiftedPoints, sidewalkFill } from './hillstone-kerb.mjs';
import { PIER39_CROSSING, pier39Paint, onTrackBed } from './pier39-crossing.mjs';
import { hillstoneStrips, fillGeometry, bikeLaneStripes } from './index.js';
import { PARK_SIGN, bedRing, bedPoint, addParkSign } from '../hyde-pier/park-sign.js';
import { makeRoute } from '../route.mjs';
import { spawnCab, advanceCab, tourInput, DT } from '../journey.mjs';
import { stepCurb, wheelSupports, restingSuspension } from '../suspension.mjs';
import { CAR } from '../../src/sim/car.ts';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const raw = json('roads.json');
const { world, roads, route } = prepareWorld(read('world.colliders.bin'), raw, json('boundary.json'));
const drawn = (x, z) => meshGroundHeight(world, x, z);
const routeCurbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const curbTop = stoneTop(routeCurbs.segments);
const forecourt = createForecourt(routeCurbs, drawn, curbTop);
const { strips, geometry: apronGeo } = forecourt;
const apron = apronHeight(apronGeo);
const { markings } = prepareStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') });
const stream = createNeighborhoodCurbs(curbRoads(roads), world, { route, markings });

/**
 * The walker's ground as main.js composes it here: the sim terrain, the drawn tile ground (the foot
 * pavement indexes the tiles' fc:ground triangles), or a reachable curb or paved surface.
 */
function walkProfile(from, to, given, step = 0.1) {
  const surfaces = [drawn, ...given];
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]), n = Math.round(len / step), out = [];
  let feet = null;
  for (let i = 0; i <= n; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / n, z = from[1] + ((to[1] - from[1]) * i) / n;
    const ref = feet ?? Math.max(...surfaces.map((f) => f(x, z) ?? -Infinity), drawn(x, z));
    const terrain = surfaceHeight(world, x, z, ref);
    let y = terrain;
    for (const f of surfaces) { const h = f(x, z); if (h != null && h <= ref + ROOF_STEP_M) y = Math.max(y, h); }
    out.push({ d: i * step, y });
    feet = y;
  }
  return out;
}
const maxStep = (p) => p.slice(1).reduce((m, q, i) => Math.max(m, Math.abs(q.y - p[i].y)), 0);
const across = (seg, f, inside = 0.8, beyond = 6) => {
  const x = seg.a.x + (seg.b.x - seg.a.x) * f, z = seg.a.z + (seg.b.z - seg.a.z) * f, nx = seg.a.nx, nz = seg.a.nz, w = seg.width;
  return [[x + nx * (w - inside), z + nz * (w - inside)], [x + nx * (w + beyond), z + nz * (w + beyond)]];
};

test('forecourt: the curb reaches grade, the grain wraps the faces and the walk stays level', () => {
  const { positions } = curbGeometry(strips);
  const slab = new Float32Array(strips.length * 24), part = new Float32Array(strips.length * 12);
  assert.ok(apronGeo.part.every(p => p === FERRY_PAVING));
  let start = 0;
  for (const { a, b, width } of strips) for (const end of [a, b]) {
    const y = i => positions[(start + i) * 3 + 1];
    const top = [y(1), y(2), y(3), y(4)];
    slab[2 * start + 11] = width;
    finishFerryCurb(positions, slab, part, start);
    assert.deepEqual([y(1), y(2), y(3), y(4)], top);
    assert.ok(y(0) < end.y - CURB_BASE_LIFT && y(5) < end.outerY - CURB_BASE_LIFT);
    assert.ok(Math.abs(y(0) - y(1) - slab[2 * start + 1]) < 1e-5);
    assert.ok(Math.abs(y(4) - y(5) - (slab[2 * start + 11] - width)) < 1e-5);
    assert.equal(part[start + 2], FERRY_PAVING);
    assert.equal(part[start + 3], FERRY_PAVING);
    start += 6;
  }
});

test('forecourt: every strip in front of the building, on both sides of the pavilion, had a ledge', () => {
  const xs = strips.map((s) => ferryLocal((s.a.x + s.b.x) / 2, (s.a.z + s.b.z) / 2)[0]);
  assert.ok(strips.length >= 75, `strips ${strips.length}`);
  assert.ok(xs.some((x) => x < -22.52) && xs.some((x) => x > 22.52) && xs.some((x) => Math.abs(x) < 22.52), 'south wing, pavilion and north wing');
  assert.ok(Math.min(...xs) < -93.6 && Math.max(...xs) > 93.6, 'from end to end of the building');
  for (const seg of strips) {
    const [p0, p1] = across(seg, 0.5);
    assert.ok(maxStep(walkProfile(p0, p1, [curbTop])) > 0.3, `strip at s=${seg.a.s} had no ledge`);
  }
});

test('forecourt: the reported spot (c12553201 stations 235.5 to 238, game point -25.45, -1.92) is graded', () => {
  assert.ok(strips.some((s) => s.a.s === 235.5), 'the reported strip is in the forecourt');
  // The contact replay's three samples: the stone, then two plaza points 0.12 and 0.52 m on.
  const samples = [[-25.450952818601177, -1.9170066766620972], [-25.352305699921583, -1.9876503158236818], [-25.031702564212903, -2.2172421430988316]];
  // (3.1953 when the replay was recorded; the race course grade, city-surfaces/course-grade.mjs, levels
  // the carriageway the strip stands beside and raised this stone 3.6 cm; with the Embarcadero laid level, road-level, it stood at 3.138; with the sidewalk level across its full width, at 3.128)
  assert.ok(Math.abs(curbTop(...samples[0]) - 3.128) < 0.002, 'the stone top the replay recorded, beside the level street');
  assert.equal(curbTop(...samples[1]), null);
  // (2.813 then; the graded road vertex beside the strip lifts this plaza point 3.6 cm, the strip as much)
  assert.ok(drawn(...samples[1]) < 2.86, 'the plaza the walker fell to');
  const before = walkProfile(samples[0], samples[2], [curbTop], 0.05), after = walkProfile(samples[0], samples[2], [curbTop, apron], 0.05);
  assert.ok(maxStep(before) > 0.3, `before ${maxStep(before)}`);
  assert.ok(maxStep(after) <= 0.015, `after ${maxStep(after)}`);
});

test('forecourt: walking across the edge, no step over 3 cm between samples 10 cm apart, both ways', () => {
  let worst = 0, where = null;
  for (const seg of strips) for (const f of [0.1, 0.5, 0.9]) {
    const [p0, p1] = across(seg, f);
    const out = walkProfile(p0, p1, [curbTop, apron]), back = walkProfile(p1, p0, [curbTop, apron]);
    const step = Math.max(maxStep(out), maxStep(back));
    if (step > worst) { worst = step; where = { s: seg.a.s, f, out: out.map((q) => +q.y.toFixed(3)) }; }
  }
  assert.ok(worst <= 0.03, `largest step ${worst.toFixed(3)} m at ${JSON.stringify(where)}`);
});

test('forecourt: the market crowd and a walking player stand on the same paving', () => {
  const crowd = createCrowd(route, world, routeCurbs, {
    areas: AREAS.filter(a => a.id === 'ferry'), curbTop, apronHeight: forecourt.height,
  });
  const onSlope = crowd.people.filter(p => apron(p.x, p.z) > drawn(p.x, p.z) + .10);
  assert.ok(onSlope.length > 0, 'exercise actual shoppers beside the stalls');
  for (const p of onSlope) {
    assert.ok(Math.abs(crowd.surface(p.x, p.z, p.base) - apron(p.x, p.z)) < .001);
  }
  const support = (x, z) => curbTop(x, z) ?? forecourt.height(x, z);
  const [stone, plaza] = across(strips.find(s => s.a.s === 235.5), .5);
  for (const [[x, z], [gx, gz]] of [[stone, plaza], [plaza, stone]]) {
    let foot = makeFoot(x, support(x, z) ?? drawn(x, z), z, Math.atan2(gx - x, z - gz));
    const distance = () => Math.hypot(foot.x - gx, foot.z - gz);
    for (let i = 0; i < 500 && distance() > .05; i++) {
      foot = stepFoot(world, foot, { throttle: 1, steer: 0, brake: 0, actions: 0 }, [], [], support);
      assert.ok(foot.grounded);
      assert.ok(Math.abs(crowd.surface(foot.x, foot.z) - foot.y) < .005);
    }
    assert.ok(distance() <= .05, 'crossed the entire apron');
  }
});

test('forecourt: visitors leaving the hall follow the apron as they turn back toward the doors', () => {
  const visitors = createNeighborhoodWalkers(null, world, { apronHeight: forecourt.height });
  const car = { x: 100, z: 170, heading: 0 };
  let climbed = 0;
  for (let i = 0; i < 20 / DT; i++) {
    for (const person of visitors.step({ x: 0, z: 0 }, car, null, DT)) {
      const y = apron(person.x, person.z);
      if (y == null) continue;
      climbed = Math.max(climbed, y - drawn(person.x, person.z));
      assert.ok(Math.abs(person.y - y) < .001);
    }
  }
  assert.ok(climbed > .10, 'the visitor path crosses the raised paving');
});

test('forecourt: tyres follow both seams of the slope without lifting the Embarcadero lane', () => {
  const contact = (x, z) => forecourt.tireHeight(x, z) ?? routeCurbs.contact(x, z);
  for (const seg of strips) {
    const { a, b } = seg;
    const point = u => [(a.x + b.x) / 2 + a.nx * u, (a.z + b.z) / 2 + a.nz * u];
    for (const u of [-7, -1, -.05]) assert.equal(forecourt.tireHeight(...point(u)), null);
    let previous;
    for (let k = 10; k <= 155; k++) {
      const [x, z] = point(k * .05);
      const road = drawn(x, z);
      const paving = curbTop(x, z) ?? apron(x, z) ?? road;
      const tyre = road + .205 + contact(x, z);
      assert.ok(Math.abs(tyre - paving) < .005, 'tyre follows curb, apron and bare plaza');
      if (previous != null) assert.ok(Math.abs(tyre - previous) < .03, 'no step at either seam');
      previous = tyre;
    }
  }
  const segment = strips.find(s => s.a.s === 235.5);
  const [x, z] = across(segment, .5, -2)[0];
  const { nx, nz } = segment.a;
  const wheels = wheelSupports({ x, z, heading: Math.atan2(nx, -nz) }, contact);
  assert.ok(wheels[0] < 0 && wheels[1] < 0 && wheels[2] > 0 && wheels[3] > 0,
    'front wheels below the road plane while the rear wheels are still above');
});

test('forecourt: the apron meets the plaza, keeps off the arcades and has no ledge of its own', () => {
  const p = apronGeo.positions;
  let low = Infinity, near = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    low = Math.min(low, p[i + 1] - drawn(p[i], p[i + 2]));
    near = Math.max(near === Infinity ? -Infinity : near, ferryLocal(p[i], p[i + 2])[1]);
  }
  assert.ok(low >= FORECOURT.lift - 1e-3, `apron below the ground by ${-low}`);
  assert.ok(near < -7, `apron reaches ${near.toFixed(2)} m from the street face`);
  // Along the kerb, just behind the strips: the ends taper down at no more than 2.5 cm in 10 cm.
  const first = strips[0], last = strips.at(-1);
  for (const [seg, end, sign] of [[first, first.a, -1], [last, last.b, 1]]) {
    const ux = (seg.b.x - seg.a.x) / seg.len * sign, uz = (seg.b.z - seg.a.z) / seg.len * sign;
    for (const d of [0.3, 1.5, 3]) {
      const x = end.x + end.nx * (seg.width + d), z = end.z + end.nz * (seg.width + d);
      const prof = [];
      for (let k = 0; k <= 25; k++) { const h = apron(x + ux * (k * 0.1 - 0.5), z + uz * (k * 0.1 - 0.5)); prof.push({ y: h ?? drawn(x + ux * (k * 0.1 - 0.5), z + uz * (k * 0.1 - 0.5)) }); }
      assert.ok(maxStep(prof) <= 0.03, `end taper step ${maxStep(prof)}`);
    }
  }
});

test('1800 Montgomery: the southbound carriageway keeps its median edge and its land-side kerb moves 4 m', () => {
  const e = roads.edges.find((r) => r.id === HILLSTONE_KERB.edge);
  assert.equal(e.widthM, 10.7);
  assert.equal(e.lanes, 2);
  // (its two ends are the Embarcadero correction's: the median joins at Bay St and Chestnut St, 2026-11-29)
  const joined = embarcaderoCorrection().points[HILLSTONE_KERB.edge];
  assert.deepEqual(e.points[0], joined[0]);
  assert.deepEqual(e.points.at(-1), joined.at(-1));
  assert.deepEqual(correctHillstoneKerb(roads), roads, 'idempotent');
  const bad = { ...raw, edges: raw.edges.map((r) => (r.id === HILLSTONE_KERB.edge ? { ...r, points: r.points.map(([x, z]) => [x + 1, z]) } : r)) };
  assert.throws(() => correctHillstoneKerb(bad), /not the record/);
  // The straights' median edge: old centre + 7.35 left, new centre + 5.35 left, within 2 cm.
  const moved = shiftedPoints(DATASF_SOUTHBOUND.points, 2.0);
  for (const i of [1, 2, 3]) assert.ok(Math.abs(Math.hypot(moved[i][0] - DATASF_SOUTHBOUND.points[i][0], moved[i][1] - DATASF_SOUTHBOUND.points[i][1]) - 2.0) < 0.03);
});

test('1800 Montgomery: a sidewalk along the whole wall, 3.5 to 4.6 m wide, and walking along it is level', () => {
  const kerb = hillstoneStrips(stream, roads);
  assert.ok(kerb.length > 60, `land-side strips ${kerb.length}`);
  const fills = sidewalkFill(kerb, [hillstoneWalls]);
  const fill = apronHeight(fillGeometry(fills, drawn));
  const strip = (x, z) => { let best = null; for (const s of kerb) { const t = ((x - s.a.x) * (s.b.x - s.a.x) + (z - s.a.z) * (s.b.z - s.a.z)) / s.len ** 2; if (t < -0.02 || t > 1.02) continue; const u = (x - s.a.x - (s.b.x - s.a.x) * t) * s.a.nx + (z - s.a.z - (s.b.z - s.a.z) * t) * s.a.nz; if (u >= 0 && u <= s.width) best = Math.max(best ?? -Infinity, drawn(x, z) + CURB_BASE_LIFT + CURB_HEIGHT); } return best; };
  const A = [-989, -1164.82], B = [-1010.66, -1180.53], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], out = [-d[1], d[0]];
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const w = [A[0] + d[0] * L * t, A[1] + d[1] * L * t];
    // Clearance: from the wall out to the first kerb face (the strip's inner edge).
    let k = 0.15;
    while (k < 8 && (strip(w[0] + out[0] * k, w[1] + out[1] * k) ?? fill(w[0] + out[0] * k, w[1] + out[1] * k)) !== null) k += 0.05;
    assert.ok(k >= 3.5 && k <= 4.6, `sidewalk ${k.toFixed(2)} m at t=${t}`);
  }
  const p0 = [A[0] + out[0] * 1 - d[0] * 3, A[1] + out[1] * 1 - d[1] * 3], p1 = [B[0] + out[0] * 1 + d[0] * 3, B[1] + out[1] * 1 + d[1] * 3];
  const prof = walkProfile(p0, p1, [strip, fill]);
  assert.ok(maxStep(prof) <= 0.03, `along the wall ${maxStep(prof)}`);
  const plen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  for (const q of prof) {
    const x = p0[0] + (p1[0] - p0[0]) * q.d / plen, z = p0[1] + (p1[1] - p0[1]) * q.d / plen;
    assert.ok(q.y > drawn(x, z) + 0.3, `on the road at ${q.d.toFixed(1)} m`);
  }
  // The bike lane: one green band and one line per strip, all in the carriageway.
  const bike = bikeLaneStripes(kerb);
  assert.equal(bike.length, kerb.length * 2);
});

test('1800 Montgomery: the cab drives the corrected block through both corners without touching the new kerb', () => {
  // Southbound: c12560101 into node n24881000, the corrected c12559101, then c12557101 from n34013000.
  const parts = ['c12560101', HILLSTONE_KERB.edge, 'c12557101'].map((id) => roads.edges.find((e) => e.id === id))
    .map((e) => ({ id: e.id, name: e.name, width: e.widthM, lanes: e.lanes, oneway: e.oneway, points: e.points }));
  const r = makeRoute({ edges: parts, districts: [] });
  const first = r.streets[1].s, last = r.streets[2].s;
  const contact = stream.contactWith(routeCurbs.contact);
  let car = spawnCab(world, r, first - 50);
  stream.prime(car);
  let susp = restingSuspension(wheelSupports(car, contact)), climbed = 0, near = Infinity;
  const A = [-989, -1164.82], B = [-1010.66, -1180.53];
  for (let t = 0; t < 60 * 90; t++) {
    stream.update(car);
    const pos = r.nearest(car.x, car.z);
    const advanced = advanceCab(world, car, tourInput(r, car, pos, null), [], [], 1);
    ({ car, suspension: susp } = stepCurb(advanced, susp, contact, DT));
    // Every wheel's curb contact (the new kerb strips included) stays zero.
    for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
      const x = car.x + fx * u * CAR.halfLength - fz * v * CAR.halfWidth, z = car.z + fz * u * CAR.halfLength + fx * v * CAR.halfWidth;
      climbed = Math.max(climbed, contact(x, z));
    }
    const dx = B[0] - A[0], dz = B[1] - A[1], f = Math.max(0, Math.min(1, ((car.x - A[0]) * dx + (car.z - A[1]) * dz) / (dx * dx + dz * dz)));
    near = Math.min(near, Math.hypot(car.x - A[0] - dx * f, car.z - A[1] - dz * f));
    if (pos.s > last + 40) break;
  }
  assert.ok(r.nearest(car.x, car.z).s > last + 30, 'drove past the second corner');
  assert.equal(car.hits, 0);
  assert.equal(climbed, 0, `a wheel met a curb (${climbed})`);
  assert.ok(near > 5.4, `cab centre ${near.toFixed(2)} m from the restaurant wall`);
});

test('Pier 39: two crossing lines square to the road, kerb to kerb, lane lines, nothing on the setts', () => {
  const paint = pier39Paint(roads);
  const bars = paint.filter((s) => s.kind === 'crossing');
  assert.equal(bars.length, 4, 'two lines, each split by the track bed');
  const wb = roads.edges.find((e) => e.id === PIER39_CROSSING.westbound), [ax, az] = wb.points[2], [bx, bz] = wb.points[3];
  const ux = (bx - ax) / Math.hypot(bx - ax, bz - az), uz = (bz - az) / Math.hypot(bx - ax, bz - az);
  for (const s of bars) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), dot = ((s.b[0] - s.a[0]) * ux + (s.b[1] - s.a[1]) * uz) / len;
    assert.ok(Math.abs(dot) < Math.sin((2 * Math.PI) / 180) + 0.01, `crossing line not square (${dot})`);
  }
  const span = (x) => bars.filter((s) => Math.abs(s.a[0] - x) < 3).reduce((m, s) => m + Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), 0);
  assert.ok(span(-1514) > 13 && span(-1509.5) > 13, 'each line crosses the road except the setts');
  for (const kind of ['centre', 'lane', 'track-edge']) assert.ok(paint.some((s) => s.kind === kind), kind);
  for (const s of paint) for (const t of [0, 0.5, 1]) {
    const x = s.a[0] + (s.b[0] - s.a[0]) * t, z = s.a[1] + (s.b[1] - s.a[1]) * t;
    assert.ok(!onTrackBed(x, z, 0.02), `paint on the setts at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    assert.ok(x <= PIER39_CROSSING.east + 1 && x >= PIER39_CROSSING.west - 1, `paint at x ${x.toFixed(2)}, past the footbridge or the track bed end`);
  }
});

test('Maritime park sign: a bed inside the park at Hyde and Jefferson, clear of the sidewalk, solid to walkers', () => {
  const ring = bedRing();
  const inside = (x, z) => { let k = false; for (let i = 0, j = parkPaths.length - 1; i < parkPaths.length; j = i++) { const [xi, zi] = parkPaths[i], [xj, zj] = parkPaths[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) k = !k; } return k; };
  for (const [x, z] of ring) assert.ok(inside(x, z), `bed corner ${x.toFixed(2)}, ${z.toFixed(2)} outside the park`);
  // The reviewed centre (-2392.3, -1327.6) is inside the bed.
  assert.ok(Math.hypot(PARK_SIGN.centre[0] + 2392.3, PARK_SIGN.centre[1] + 1327.6) < 0.6);
  const kit = new Builder(), group = { children: [], add(o) { this.children.push(o); } };
  const sign = addParkSign(kit, group, (x, z) => meshGroundHeight(world, x, z));
  assert.equal(group.children.length, 1);
  assert.ok(kit.p.length / 9 < 20000, `${kit.p.length / 9} triangles`);
  const [ex, ez] = bedPoint(0, PARK_SIGN.across / 2 + 0.2);
  assert.ok(sign.nearby({ x: ex, z: ez }).some((c) => Math.hypot(c.x - ex, c.z - ez) < c.r + 0.35), 'the bed blocks a walker beside it');
  assert.equal(sign.nearby({ x: -2392.5, z: -1340 }).length, 0);
});
