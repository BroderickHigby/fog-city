// The areas' challenges on the real city (README.md): what placement.spec-node.mjs asks of the first 43, for
// every area challenge, plus: each area district is a city district, and each challenge starts inside its own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../../src/sim/car.ts';
import { groundWater, meshGroundHeight } from '../../../src/sim/world.ts';
import { advanceCab, DT } from '../../journey.mjs';
import { prepareWorld } from '../../world.mjs';
import { ALL_CHALLENGES, DISTRICTS, MORE_DISTRICTS, RULES, forward, resolveChallenge } from '../challenges.mjs';
import { pickDrops } from '../drops.mjs';
import { SIGHT } from '../kinds/photo.mjs';
import { AREA_CHALLENGES, AREA_LIST, AREA_SIGHTS } from './index.mjs';

const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const CITY = new Map(JSON.parse(source('districts.json')).districts.map((d) => [d.id, d]));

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
const inRing = (x, z, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
};
const inDistrict = (x, z, d) => (d.polygons ?? []).some(([outer, ...holes]) => inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h)));

// Every challenge resolved the way the game does (index.js), so the areas' starts keep apart from all of them.
const env = { roads, world, ground };
const resolvedAll = ALL_CHALLENGES.filter((c) => !c.truck).map((c) => { try { return resolveChallenge(c, env); } catch { return null; } }).filter((c) => c?.start);
const areaIds = new Set(AREA_CHALLENGES.map((c) => c.id));
const resolved = AREA_CHALLENGES.map((c) => ({ c, r: resolveChallenge(c, env) }));

test('each area: an id, its districts in id order, each a city district with its own name, in one area only', () => {
  const seen = new Set([...DISTRICTS, ...MORE_DISTRICTS].map((d) => d.id));
  for (const a of AREA_LIST) {
    assert.match(a.id, /^[a-z]+$/);
    const ids = a.districts.map((d) => d.id);
    assert.deepEqual(ids, [...ids].sort(), `${a.id}: districts in id order`);
    for (const d of a.districts) {
      assert.ok(!seen.has(d.id), `${d.id} is listed twice (another area, DISTRICTS or MORE_DISTRICTS)`);
      seen.add(d.id);
      assert.equal(d.name, CITY.get(d.id)?.name, `${d.id}: the city's own id and name (public/tiles/sf/districts.json)`);
      assert.ok(Number.isFinite(d.x) && Number.isFinite(d.z), d.id);
    }
  }
});

test('each area challenge is in one of its own area\'s districts, with no ramp truck', () => {
  for (const a of AREA_LIST) {
    const own = new Set(a.districts.map((d) => d.id));
    for (const c of a.challenges) {
      assert.ok(own.has(c.district), `${c.id}: district ${c.district} is not one of ${a.id}'s`);
      assert.ok(!c.truck, `${c.id}: the ramp trucks stand in the Presidio`);
    }
  }
});

test('the new sights of the photo hunts: an id of their own, a name, a place in the city and a range', () => {
  for (const s of AREA_SIGHTS) {
    assert.match(s.id, /^[a-z][a-zA-Z0-9]*$/, `sight id ${s.id} (camelCase, as in SIGHT)`);
    assert.ok(!SIGHT[s.id], `${s.id} is already in kinds/photo.mjs SIGHT: name it by its id`);
    assert.ok(typeof s.name === 'string' && s.name.length > 0 && s.name.length <= 40, `${s.id}: name`);
    assert.ok(s.lat > 37.70 && s.lat < 37.84 && s.lon > -122.52 && s.lon < -122.35, `${s.id}: lat and lon in the city`);
    assert.ok(s.range >= 100 && s.range <= 6000, `${s.id}: range`);
  }
  for (const c of AREA_CHALLENGES.filter((k) => k.kind === 'photo')) {
    for (const t of c.targets) assert.ok(typeof t === 'object' || SIGHT[t], `${c.id}: no sight ${t}`);
  }
});

for (const { c, r } of resolved) test(`${c.id}: placed inside ${c.district}, beside a street, on dry ground, apart from the others`, () => {
  assert.ok(r?.start && Number.isFinite(r.start.x) && Number.isFinite(r.start.z), 'not placed');
  assert.ok(inDistrict(r.start.x, r.start.z, CITY.get(c.district)), `the start (${r.start.x.toFixed(0)}, ${r.start.z.toFixed(0)}) is outside ${c.district}`);
  assert.ok(roadDist(r.start.x, r.start.z) < 22, 'street ' + roadDist(r.start.x, r.start.z).toFixed(1) + ' m away');
  assert.ok(!groundWater(world, r.start.x, r.start.z), 'in the water');
  for (const o of resolvedAll) if (o.id !== c.id) assert.ok(Math.hypot(o.start.x - r.start.x, o.start.z - r.start.z) > 25, 'too close to ' + o.id);
});

test('every area time trial builds along the streets, 0.6 to 3 km, with a par', () => {
  for (const { c, r } of resolved.filter(({ c: k }) => k.kind === 'trial')) {
    assert.ok(r.course.length > 600 && r.course.length < 3000, c.id + ' ' + r.course.length);
    assert.ok(r.par > 30 && r.par < 200, c.id);
  }
});

test('the area speed traps have a straight street from the marker to the camera', () => {
  for (const { c, r } of resolved.filter(({ c: k }) => k.kind === 'trap')) {
    const { fx, fz } = forward(r.heading);
    for (let a = 0; a <= r.runUp + 30; a += 10) {
      const x = r.start.x + fx * a, z = r.start.z + fz * a;
      assert.ok(roadDist(x, z) < 12, `${c.id} at ${a} m: ${roadDist(x, z).toFixed(1)}`);
    }
  }
});

test('every area delivery finds five doors on the streets round its start', () => {
  for (const { c, r } of resolved.filter(({ c: k }) => k.kind === 'delivery')) {
    const drops = pickDrops(roads, c.id, r.start, { ok: (x, z) => !groundWater(world, x, z) });
    assert.equal(drops.length, RULES.delivery.drops, c.id);
  }
});

// The hill jumps: the game's car from a standing start at the marker, full throttle on the street's line
// (as placement.spec-node.mjs flies the first ones).
for (const { c, r } of resolved.filter(({ c: k }) => k.kind === 'jump')) test(`${c.name}: from its marker the car takes off near the crest and lands on ${c.street}`, () => {
  const { fx, fz } = forward(r.heading);
  let car = makeCar(r.start.x, r.start.z, r.heading, ground(r.start.x, r.start.z)), air = 0, off = null, land = null;
  for (let t = 0; t < 25 / DT && !land; t++) {
    const along = (car.x - r.crest.x) * fx + (car.z - r.crest.z) * fz, across = -(car.x - r.crest.x) * fz + (car.z - r.crest.z) * fx;
    const steer = Math.max(-1, Math.min(1, -across * .15 - Math.atan2(Math.sin(car.heading - r.heading), Math.cos(car.heading - r.heading)) * 1.5));
    const before = car;
    car = advanceCab(world, car, { throttle: along < 30 ? 1 : 0, steer, brake: along > 40 ? 1 : 0, actions: 0 });
    if (!car.grounded) { air++; off ??= { ...before, along }; }
    else if (air) { if (air > 6) land = car; else { air = 0; off = null; } }
  }
  assert.ok(land, 'no jump');
  const dist = Math.hypot(land.x - off.x, land.z - off.z);
  assert.ok(off.along > (r.takeoff ?? 0) - 25 && off.along < 45, 'take-off at ' + off.along.toFixed(0));
  assert.ok(dist >= r.par * 0.5, `${dist.toFixed(1)} m against par ${r.par}`);
  assert.ok(roadDist(land.x, land.z) < 6, 'landed off the street');
});

test('the area ids are new: none is also one of the first 43 or a kind\'s own', () => {
  for (const c of ALL_CHALLENGES) if (!AREA_CHALLENGES.includes(c)) assert.ok(!areaIds.has(c.id), c.id);
});
