// Playground placement on the real city: every district has three things to do within 300 m of its main
// sight, every time trial builds along the streets, every marker stands on a street, every hill jump
// flies the game's car from its own marker, and every delivery finds five doors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';
import { advanceCab, DT } from '../journey.mjs';
import { prepareWorld } from '../world.mjs';
import { buildCourse } from '../race/courses.mjs';
import { createStuntCourse } from '../stunts/course.mjs';
import { CHALLENGES, DISTRICTS, resolveChallenge, forward, RULES } from './challenges.mjs';
import { pickDrops } from './drops.mjs';
import { trialPar } from './score.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const trucks = createStuntCourse(ground).trucks;
const segs = roads.edges.filter((e) => e.name && !['stairs', 'path', 'freeway'].includes(e.kind)).flatMap((e) => e.points.slice(1).map((p, i) => [e.points[i], p]));
function roadDist(x, z) {
  let best = Infinity;
  for (const [[ax, az], [bx, bz]] of segs) {
    if (Math.min(Math.abs(ax - x), Math.abs(bx - x)) > 300) continue;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}
const resolved = CHALLENGES.map((c) => {
  const r = resolveChallenge(c, { trucks });
  if (c.kind !== 'trial') return r;
  const course = buildCourse(roads, { id: c.id, name: c.name, stops: c.stops, start: 15, runOut: 20 });
  return { ...r, course, par: trialPar(course.length), start: { x: course.startPose.x, z: course.startPose.z, heading: course.startPose.heading } };
});

test('ids are unique and every challenge names a district and a line', () => {
  assert.equal(new Set(CHALLENGES.map((c) => c.id)).size, CHALLENGES.length);
  for (const c of CHALLENGES) assert.ok(DISTRICTS.some((d) => d.id === c.district) && c.line && c.name, c.id);
});

test('each of the 10 districts (and Nob Hill) has at least 3 things to do within 300 m of its main sight', () => {
  for (const d of DISTRICTS) {
    const near = resolved.filter((c) => Math.hypot(c.start.x - d.x, c.start.z - d.z) <= 300);
    assert.ok(near.length >= 3, `${d.name}: ${near.map((c) => c.id).join(', ')}`);
  }
  assert.ok(DISTRICTS.length >= 10);
});

test('every time trial builds along the streets, 0.6 to 3 km, with a par', () => {
  for (const c of resolved.filter((k) => k.kind === 'trial')) {
    assert.ok(c.course.length > 600 && c.course.length < 3000, c.id + ' ' + c.course.length);
    assert.ok(c.par > 30 && c.par < 200, c.id);
  }
});

test('every marker stands on or beside a street, apart from the others, on dry ground', () => {
  for (const c of resolved) {
    if (c.truck) continue; // (the ramp trucks stand in a parking lot)
    assert.ok(roadDist(c.start.x, c.start.z) < 22, c.id + ' ' + roadDist(c.start.x, c.start.z).toFixed(1));
    assert.ok(!groundWater(world, c.start.x, c.start.z), c.id);
    for (const o of resolved) if (o !== c) assert.ok(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z) > 25, c.id + ' and ' + o.id);
  }
});

test('the speed traps have a straight street from the marker to the camera', () => {
  for (const c of resolved.filter((k) => k.kind === 'trap')) {
    const { fx, fz } = forward(c.heading);
    for (let a = 0; a <= c.runUp + 30; a += 10) {
      const x = c.start.x + fx * a, z = c.start.z + fz * a;
      assert.ok(roadDist(x, z) < 12, `${c.id} at ${a} m: ${roadDist(x, z).toFixed(1)}`);
    }
  }
});

test('every delivery finds five doors on the streets round its start', () => {
  for (const c of resolved.filter((k) => k.kind === 'delivery')) {
    const drops = pickDrops(roads, c.id, c.start, { ok: (x, z) => !groundWater(world, x, z) });
    assert.equal(drops.length, RULES.delivery.drops, c.id);
    assert.deepEqual(drops, pickDrops(roads, c.id, c.start, { ok: (x, z) => !groundWater(world, x, z) })); // (the same every time)
  }
});

// (playthrough 2026-12-14: the Chestnut St and Steiner St run-ups left the street by 7.8 m and 5.4 m, through
// the parked cars and onto the sidewalk; a player put on the marker faced the parked cars)
// (the distance to the jump's own street where the road file maps it beside the point; a gap in the file is skipped)
function streetOffset(name, x, z) {
  let best = null;
  for (const e of roads.edges) if (e.name === name) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], dx = bx - ax, dz = bz - az, t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
    if (t < 0 || t > 1) continue;
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (best === null || d < best) best = d;
  }
  return best;
}
test('every hill jump\'s run-up stays in the middle of its street, from the marker to the crest', () => {
  let checked = 0;
  for (const c of resolved.filter((k) => k.kind === 'jump' && !k.truck)) {
    const { fx, fz } = forward(c.heading);
    for (let a = 0; a <= c.runUp; a += 10) {
      const d = streetOffset(c.street, c.crest.x - fx * a, c.crest.z - fz * a);
      if (d === null) continue;
      checked++;
      assert.ok(d < 2.5, `${c.id} ${a} m before the crest: ${d.toFixed(1)} m from the middle of ${c.street}`);
    }
  }
  assert.ok(checked > 80, 'only ' + checked + ' points beside a mapped street');
});

// The hill jumps: the game's car from a standing start at the marker, full throttle on the street's line.
for (const c of resolved.filter((k) => k.kind === 'jump' && !k.truck)) test(`${c.name}: from its marker the car takes off near the crest and lands on ${c.street}`, () => {
  const { fx, fz } = forward(c.heading);
  let car = makeCar(c.start.x, c.start.z, c.heading, ground(c.start.x, c.start.z)), air = 0, off = null, land = null;
  for (let t = 0; t < 25 / DT && !land; t++) {
    const along = (car.x - c.crest.x) * fx + (car.z - c.crest.z) * fz, across = -(car.x - c.crest.x) * fz + (car.z - c.crest.z) * fx;
    const steer = Math.max(-1, Math.min(1, -across * .15 - Math.atan2(Math.sin(car.heading - c.heading), Math.cos(car.heading - c.heading)) * 1.5));
    const before = car;
    car = advanceCab(world, car, { throttle: along < 30 ? 1 : 0, steer, brake: along > 40 ? 1 : 0, actions: 0 });
    if (!car.grounded) { air++; off ??= { ...before, along }; }
    else if (air) { if (air > 6) land = car; else { air = 0; off = null; } }
  }
  assert.ok(land, 'no jump');
  const dist = Math.hypot(land.x - off.x, land.z - off.z);
  assert.ok(off.along > (c.takeoff ?? 0) - 25 && off.along < 45, 'take-off at ' + off.along.toFixed(0));
  assert.ok(dist >= c.par * 0.5, `${dist.toFixed(1)} m against par ${c.par}`);
  assert.ok(roadDist(land.x, land.z) < 6, 'landed off the street');
});
