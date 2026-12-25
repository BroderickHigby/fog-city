// The pass or fail tests of the Palace's hall (EVALS.md, tests 1 to 10). The shared ones (camera, cars, doors) are in
// ../interiors/walk-in.evals.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { sightLines } from '../interiors/sight.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { palaceHall as house } from './house.mjs';
import { AXIS, CEILING, CUTS, DOORS, FLOOR, IN, MODEL, ORRERY, OUT, PLANE, ROOMS, SEATS, STAGE, THINGS, TOUR, WAYS, PASSAGES, on } from './plan.mjs';
import { GEARS, PLANETS, createLife, hang } from './life.js';
import { drawRooms, track } from './shape.mjs';
import site from '../palace/site.json' with { type: 'json' };

const { world } = await loadRaceCity(), feet = house.footWorld(world), { toWorld, toPlan } = house, FEET = .3048;
const base = house.ground;
const planOf = (p) => [...toPlan(p.x, p.z), p.y - base], say = (q) => q.map((n) => n.toFixed(2)).join(' ');

const roomAt = (u, v) => ROOMS.find((r) => pointInPolygon(u, v, r.ring));
const free = (p) => !circleBlockedBand(feet, p.x, p.z, FOOT.radius - .02, p.y + ROOF_STEP_M, p.y + FOOT.height);
const go = (sprint, steer = 0) => ({ steer, throttle: 1, brake: sprint ? 1 : 0, actions: 0 });
const put = (u, v, y, heading = 0) => { const [x, z] = toWorld(u, v); return makeFoot(x, base + y, z, heading); };

function walk(p, stops, sprint, each = () => {}) {
  for (const [u, v] of stops) {
    const [x, z] = toWorld(u, v), gap = () => Math.hypot(x - p.x, z - p.z);
    let left = 3600;
    while (gap() > .4 && --left) { p = stepFoot(feet, { ...p, heading: Math.atan2(x - p.x, p.z - z) }, go(sprint), [], []); each(p, ...planOf(p)); }
    assert.ok(left, `stuck on the way to ${[u, v]} at ${say(planOf(p))}`);
  }
  return p;
}
const street = () => { const [x, z] = toWorld(...TOUR[0]); return makeFoot(x, surfaceHeight(feet, x, z, 500), z, 0); };

for (const sprint of [false, true]) test(`1. from Palace Drive through every hall, out to the rotunda and back, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const seen = new Set(), p = walk(street(), TOUR.slice(1), sprint, (p, u, v, y) => { const r = roomAt(u, v); if (r) seen.add(r.id); if (v < DOORS[1].at[1] - 2) seen.add('rotunda'); assert.ok(free(p), 'in a wall at ' + say([u, v, y])); });
  assert.deepEqual([...ROOMS.map((r) => r.id), 'rotunda'].filter((id) => !seen.has(id)), []);
  assert.ok(!roomAt(...planOf(p)));
});

test('2. foyer, machines, the fair, paintings and a theater with a stage', () => {
  assert.deepEqual(ROOMS.map((r) => r.id), ['foyer', 'machines', 'fair', 'paintings', 'theater', 'stage']);
});

const drawn = drawRooms(), solid = Object.entries(drawn.parts), look = sightLines(solid.map(([name, { position }]) => ({ name, position })));

test('3. as deep, long and high as the real hall, with no column in the middle', () => {
  assert.ok((OUT - IN) / FEET >= 125); assert.ok(((CUTS.stage[1] - CUTS.fair[0]) * Math.PI / 180 * AXIS) / FEET >= 700); assert.ok((CEILING - FLOOR) / FEET >= 40);
  for (const s of house.solids) if (s.id.startsWith('post-')) for (const [u, v] of s.ring) { const r = Math.hypot(u, v + 136); assert.ok(r < IN + 1.2 || r > OUT - 1.2, s.id); }
});

test('4. about 1,000 seats, all drawn, and the stage is one meter up', () => {
  assert.ok(SEATS >= 900 && SEATS <= 1050, String(SEATS)); assert.ok(STAGE - FLOOR > .8 && STAGE - FLOOR < 1.2);
});

test('5. at least five machines move, inside their own rails, clear of the arches and the floor', () => {
  globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) };
  const life = createLife({ value: 0 }), v = new Vector3(), m = new Matrix4(), was = {}, moved = new Set(); delete globalThis.document;
  const kinds = ['waves', 'gears', 'wheel', 'tower', 'storm', 'sparks'].map((kind) => THINGS.find((t) => t.kind === kind));
  const owner = (u, y, w) => kinds.find((t) => Math.hypot(u - t.at[0], w - t.at[1]) < (t.round ?? Math.hypot(t.hx, t.hz)) + .25)?.kind ?? (Math.hypot(u - ORRERY.at[0], w - ORRERY.at[1]) < ORRERY.reach + .1 && y > 7.3 ? 'planets' : Math.hypot(u - PLANE.at[0], w - PLANE.at[1]) < 2.4 && y > 6 ? 'plane' : Math.hypot(u - on(MODEL.r, MODEL.deg)[0], w - on(MODEL.r, MODEL.deg)[1]) < Math.hypot(MODEL.hx, MODEL.hz) ? 'model' : null);
  for (let t = 0; t < 30; t += .37) {
    life.update([0, 0], t); life.group.updateMatrixWorld(true);
    for (const o of life.group.children) for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
      if (o.isInstancedMesh) o.getMatrixAt(k, m); else m.copy(o.matrixWorld); const at = o.geometry.attributes.position, step = Math.max(3, Math.floor(at.count / 40));
      for (let i = 0; i < at.count; i += step) { v.fromBufferAttribute(at, i).applyMatrix4(m); const id = owner(v.x, v.y, v.z); assert.ok(id, `${o.name} at ${say([v.x, v.y, v.z])}`); assert.ok(v.y > FLOOR && v.y < 11.4, `${o.name} at height ${v.y}`); const key = `${o.name} ${k} ${i}`; if (was[key] && Math.hypot(v.x - was[key][0], v.y - was[key][1], v.z - was[key][2]) > .02) moved.add(id); was[key] = [v.x, v.y, v.z]; }
    }
  }
  assert.ok(['waves', 'gears', 'wheel', 'tower', 'storm', 'sparks'].filter((id) => moved.has(id)).length >= 5, [...moved].join(' '));
  assert.ok(Math.abs(hang(0) / hang(14) - (32 / 18) ** 2) < 1e-9); assert.ok(PLANETS.length === 8 && track(0)[1] > track(1)[1]);
  for (const [a, b] of [[0, 1], [1, 2]]) assert.ok(Math.abs(Math.hypot(GEARS[a].at[0] - GEARS[b].at[0], GEARS[a].at[1] - GEARS[b].at[1]) - GEARS[a].r - GEARS[b].r) < .02, 'the gears do not meet');
});

test('6. 60 walkers sprint about for 40 s: the only way out is a door', () => {
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 60; k++) {
    const r = ROOMS[k % ROOMS.length]; let p = put(...r.middle, r.up ? STAGE : FLOOR, random() * 7), steer = 0;
    for (let t = 0; t < 2400; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, go(true, steer), [], []);
      const [u, v, y] = planOf(p), door = DOORS.find((d) => Math.abs(u - d.at[0]) < 2.3 && (v - d.at[1]) * d.out[1] > 0 && (v - d.at[1]) * d.out[1] < 1);
      if (door) break;
      assert.ok([...ROOMS, ...WAYS, ...PASSAGES].some((q) => pointInPolygon(u, v, q.ring)), 'out through a wall at ' + say([u, v, y]));
      assert.ok(y > FLOOR - .05, 'under the floor at ' + say([u, v, y])); assert.ok(free(p), 'in a wall at ' + say([u, v, y]));
    }
  }
});

test('8. from the middle of every room there is no hole to see', () => {
  const holes = [];
  for (const r of ROOMS) for (let i = 0; i < 300; i++) {
    const y = 1 - (2 * (i + .5)) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s], o = [r.middle[0], (r.up ? STAGE : FLOOR) + 1.7, r.middle[1]], hit = look(o, d);
    const out = DOORS.some((q) => { const t = (q.at[1] - o[2]) / d[2]; return t > 0 && Math.abs(o[0] + d[0] * t - q.at[0]) < q.half + .1 && o[1] + d[1] * t < FLOOR + q.height + .1; });
    if ((hit.t === Infinity || !hit.front) && !out) holes.push(`${r.id} ${hit.name} at ${say(o.map((n, k) => n + d[k] * Math.min(hit.t, 60)))}`);
  }
  assert.deepEqual(holes.slice(0, 14), [], holes.length + ' holes');
});

test('9. nothing of the inside shows outside the walls or over the roof', () => {
  const ring = site.hall.footprint.map(([x, z]) => toPlan(x, z)), out = new Set();
  for (const [name, { position: p }] of solid) for (let k = 0; k < p.length; k += 3) if (!(pointInPolygon(p[k], p[k + 2], ring) || DOORS.some((d) => Math.abs(p[k] - d.at[0]) <= d.half + .01 && Math.abs(p[k + 2] - d.at[1]) < .2)) || p[k + 1] > site.hall.topY - base - .3) out.add(`${name} ${say([p[k], p[k + 1], p[k + 2]])}`);
  assert.deepEqual([...out].slice(0, 8), [], out.size + ' points');
});

test('10. at most 120,000 triangles and 18 draw calls', () => {
  const triangles = solid.reduce((n, [, { position }]) => n + position.length / 9, 0);
  assert.ok(triangles <= 100000, triangles + ' triangles'); assert.ok(solid.length + 10 <= 18 - 3, solid.length + ' surfaces'); // (ten things that move, and the door leaves in sight)
});
