// The pass or fail tests of City Hall's inside (EVALS.md, tests 1 to 11). The shared ones (camera, cars, doors) are in
// ../interiors/walk-in.evals.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { sightLines } from '../interiors/sight.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { cityHallHouse as house } from './house.mjs';
import { COURT, DOOR, ENTRY, FLOOR, H, RING, ROOMS, SECOND, STAIR, TOUR, WAYS } from './plan.mjs';
import { drawRooms } from './shape.mjs';

const { world } = await loadRaceCity(), feet = house.footWorld(world), { toWorld, toPlan } = house, FEET = .3048;
const base = (() => { const [x, z] = toWorld(0, 0); return surfaceHeight(feet, x, z, 500) - FLOOR; })();
const planOf = (p) => [...toPlan(p.x, p.z), p.y - base], say = (q) => q.map((n) => n.toFixed(2)).join(' ');
const upstairs = (y) => y > SECOND - .3;
const roomAt = (u, v, y) => ROOMS.find((r) => (r.floor === SECOND) === upstairs(y) && pointInPolygon(u, v, r.ring));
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

for (const sprint of [false, true]) test(`1. from Polk Street up the steps, through every room and out, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const seen = new Set(), p = walk(street(), TOUR.slice(1), sprint, (p, u, v, y) => { const r = roomAt(u, v, y); if (r) seen.add(r.id); assert.ok(free(p), 'in a wall at ' + say([u, v, y])); });
  assert.deepEqual(ROOMS.filter((r) => !seen.has(r.id)).map((r) => r.id), []);
  assert.ok(!roomAt(...planOf(p)));
});

test('2. an entrance hall, the rotunda and two light courts; the gallery and the chamber upstairs', () => {
  assert.deepEqual(ROOMS.map((r) => [r.id, r.floor === SECOND]), [['entry', false], ['rotunda', false], ['north', false], ['south', false], ['gallery', true], ['chamber', true]]);
});

const drawn = drawRooms(), solid = Object.entries(drawn.parts).filter(([name]) => name !== 'glass');
const look = sightLines(solid.map(([name, { position }]) => ({ name, position })));

test('3. the rotunda and the light courts have their true sizes, and the dome is open for 150 feet', () => {
  const near = (a, feet) => Math.abs(a / FEET - feet) <= feet * .05;
  assert.ok(near(2 * H, 68), (2 * H) / FEET + ' ft'); // (its other side goes on into the arm with the staircase)
  assert.ok((STAIR.from[1] + RING + 7) / FEET >= 80);
  assert.ok(near(COURT.far - COURT.near, 53) && near(2 * COURT.half, 123));
  const up = look([.3, FLOOR + 1.7, -.4], [0, 1, 0]);
  assert.ok((up.t + 1.7) / FEET >= 150, (up.t + 1.7) / FEET + ' ft up');
});

test('4. the grand staircase takes less than 6 s at a sprint, without a stop', () => {
  for (const [a, b] of [[STAIR.from, STAIR.to], [STAIR.to, STAIR.from]]) {
    let p = { ...put(1, a[1] + Math.sign(a[1] - b[1]) * .8, a[2]), speed: FOOT.sprint }, ticks = 0;
    const [x, z] = toWorld(1, b[1]);
    p.heading = Math.atan2(x - p.x, p.z - z);
    while (Math.hypot(x - p.x, z - p.z) > .4) {
      const q = stepFoot(feet, p, go(true), [], []);
      assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .02, 'a stop at ' + say(planOf(q)));
      p = q; assert.ok(++ticks < 360, 'too slow');
    }
    assert.ok(Math.abs(p.y - base - b[2]) < .4);
  }
});

test('5. once around the rotunda upstairs; a sprint at the balustrade does not go over it', () => {
  walk(put(0, 23, SECOND), [[-13, 23], [-13, -13], [13, -13], [13, 23], [0, 23]], true, (p, u, v, y) => assert.ok(upstairs(y), 'fell at ' + say([u, v, y])));
  for (const [u, v] of [[-13, 0], [-13, 14.8], [13, -6.9], [13, 6.9], [0, -13], [6.9, -13], [6.5, 22], [-6.5, 22]]) for (const turn of [-.7, 0, .7]) {
    const [x, z] = toWorld(0, Math.abs(u) > 11 ? v : 0); let p = put(u, v, SECOND);
    p.heading = Math.atan2(x - p.x, p.z - z) + turn;
    for (let t = 0; t < 240; t++) { p = stepFoot(feet, p, go(true), [], []); const q = planOf(p); if (Math.abs(q[0]) < STAIR.half && q[1] < STAIR.to[1]) break; assert.ok(upstairs(q[2]), 'fell at ' + say(q)); }
  }
});

test('6. 60 walkers sprint about for 40 s: the only way out is the street door', () => {
  let seed = 17;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 60; k++) {
    const r = ROOMS[k % ROOMS.length], [u0, v0] = r.id === 'south' ? [31, 3] : r.middle;
    let p = put(u0, v0, r.floor, random() * 7), steer = 0;
    for (let t = 0; t < 2400; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, go(true, steer), [], []);
      const [u, v, y] = planOf(p);
      if (v < ENTRY.front) { assert.ok(Math.hypot(u, v - DOOR.at[1]) < 2.5, 'out through a wall at ' + say([u, v, y])); break; }
      assert.ok(ROOMS.some((q) => pointInPolygon(u, v, q.ring)) || WAYS.some((q) => pointInPolygon(u, v, q.ring)), 'out through a wall at ' + say([u, v, y]));
      assert.ok(y > FLOOR - .05, 'under the floor at ' + say([u, v, y])); assert.ok(free(p), 'in a wall at ' + say([u, v, y]));
    }
  }
});

test('8. from the middle of every room there is no hole to see', () => {
  const holes = [];
  for (const r of ROOMS) for (let i = 0; i < 300; i++) {
    const m = r.id === 'south' ? [31, 3] : r.middle, y = 1 - (2 * (i + .5)) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s], o = [m[0], r.floor + 1.7, m[1]];
    const hit = look(o, d), t = (DOOR.at[1] - o[2]) / d[2], at = [o[0] + d[0] * t, o[1] + d[1] * t];
    const door = t > 0 && t < hit.t + .5 && Math.abs(at[0]) < DOOR.half + .05 && at[1] > FLOOR - .05 && at[1] < FLOOR + DOOR.height + .05;
    if ((hit.t === Infinity || !hit.front) && !door) holes.push(`${r.id} ${hit.name} at ${say(o.map((n, k) => n + d[k] * Math.min(hit.t, 60)))}`);
  }
  assert.deepEqual(holes.slice(0, 12), [], holes.length + ' holes');
});

test('9. nothing of the inside shows on the outside of the walls, the roofs or the dome', () => {
  const out = new Set();
  for (const [name, { position: p }] of solid) for (let k = 0; k < p.length; k += 3) {
    const [u, y, v] = [p[k], p[k + 1], p[k + 2]], r = Math.hypot(u, v);
    const ok = y < 26.4 ? (Math.abs(v) < 42.4 && Math.abs(u) < 62) || (Math.abs(u) < 12 && v > -47.9 && v < 49.8) : r < 15.5;
    if (!ok) out.add(`${name} ${say([u, y, v])}`);
  }
  assert.deepEqual([...out].slice(0, 8), []);
});

test('10. at most 110,000 triangles and 14 draw calls', () => {
  const triangles = Object.values(drawn.parts).reduce((n, { position }) => n + position.length / 9, 0);
  assert.ok(triangles <= 110000, triangles + ' triangles'); assert.ok(Object.keys(drawn.parts).length <= 14 - 3); // (the door leaves' three materials)
});
