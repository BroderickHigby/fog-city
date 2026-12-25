// The pass or fail tests of the inside of Grace Cathedral (EVALS.md, tests 1 to 12). The shared ones (camera, cars, doors) are in
// ../interiors/walk-in.evals.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { sightLines } from '../interiors/sight.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { OUTLINE, graceHouse as house } from './house.mjs';
import { ALTAR, APSE, CHOIR, DOOR, FLOOR, LABYRINTH, MID, ROOMS, STEPS, THINGS, TOP, TOUR, UP, WAYS, labyrinthPath } from './plan.mjs';
import { drawRooms } from './shape.mjs';

const { world } = await loadRaceCity(), feet = house.footWorld(world), { toWorld, toPlan } = house, FEET = .3048;
const base = (() => { const [x, z] = toWorld(0, 0); return surfaceHeight(feet, x, z, 500) - FLOOR; })();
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

for (const sprint of [false, true]) test(`1. from Taylor Street through the bronze doors, every room and out, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const seen = new Set(), p = walk(street(), TOUR.slice(1), sprint, (p, u, v, y) => { const r = roomAt(u, v); if (r) seen.add(r.id); assert.ok(free(p), 'in a wall at ' + say([u, v, y])); });
  assert.deepEqual(ROOMS.filter((r) => !seen.has(r.id)).map((r) => r.id), []);
  assert.ok(!roomAt(...planOf(p)));
});

test('2. nave, two aisles, transept, choir, a chapel under each tower, the Chapel of Grace and the Nativity', () => {
  assert.deepEqual(ROOMS.map((r) => r.id), ['nave', 'north-aisle', 'south-aisle', 'transept', 'choir', 'north-tower', 'south-tower', 'chapel-of-grace', 'nativity']);
});

const drawn = drawRooms(), solid = Object.entries(drawn.parts), look = sightLines(solid.map(([name, { position }]) => ({ name, position })));

test('3. its true length, height and labyrinth, with nothing on the labyrinth', () => {
  assert.ok((Math.max(...APSE.map(([, v]) => v)) - DOOR.at[1]) / FEET >= 280); assert.ok((TOP - FLOOR) / FEET >= 85);
  for (const v of [-43.07, -20.02, 11]) assert.ok(look([MID + .05, FLOOR + 1.7, v], [0, 1, 0]).t + 1.7 >= 84 * FEET, 'a low vault over ' + v);
  const { at: [u, v], r } = LABYRINTH; assert.ok(Math.abs((2 * r) / FEET / 35 - 1) < .05);
  for (const t of THINGS) assert.ok(Math.hypot(t.at[0] - u, t.at[1] - v) > r + (t.r ?? Math.hypot(t.hu, t.hv)), t.kind + ' on the labyrinth');
});

test('4. the path of the labyrinth: one line to the middle, no crossing, and a walker can follow it', () => {
  const line = labyrinthPath(), { at: [u, v], r, hub, rings } = LABYRINTH, wide = (r - hub) / rings, along = [0];
  for (let i = 1; i < line.length; i++) { const l = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); assert.ok(l < wide * 2.2, 'a jump at ' + i); along.push(along[i - 1] + l); }
  assert.ok(Math.abs(Math.hypot(line[0][0] - u, line[0][1] - v) - r) < .1 && Math.hypot(line.at(-1)[0] - u, line.at(-1)[1] - v) < .1); assert.ok(along.at(-1) > 200);
  for (let i = 0; i < line.length; i += 2) for (let j = i + 1; j < line.length; j++) if (along[j] - along[i] > 1.2) assert.ok(Math.hypot(line[i][0] - line[j][0], line[i][1] - line[j][1]) > wide * .8, `the path meets itself at ${say(line[i])}`);
  let p = put(...line[0], FLOOR); const every = line.filter((_, i) => i % 8 === 0 || i === line.length - 1); p = walk(p, every, false); assert.ok(Math.hypot(planOf(p)[0] - u, planOf(p)[1] - v) < .5);
});

test('5. up the steps to the altar and down at a sprint, with no stop', () => {
  for (const [from, to] of [[17, 26], [29, 33.2]]) for (const line of [[from, to], [to, from]]) for (const side of [-2, 0, 2]) {
    const floorOf = (v) => (v > UP.to[1] ? ALTAR : v > STEPS.to[1] ? CHOIR : FLOOR); let p = { ...put(MID + side, line[0], floorOf(line[0])), speed: FOOT.sprint }, n = 0; const [x, z] = toWorld(MID + side, line[1]);
    while (Math.hypot(x - p.x, z - p.z) > .4) { const q = stepFoot(feet, { ...p, heading: Math.atan2(x - p.x, p.z - z) }, go(true), [], []); assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .03 && ++n < 400, 'a stop at ' + say(planOf(q))); p = q; }
    assert.ok(Math.abs(p.y - base - floorOf(line[1])) < .2, say(planOf(p)));
  }
});

test('6. 60 walkers sprint about for 40 s: the only way out is the bronze doors', () => {
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 60; k++) {
    let p = put(...ROOMS[k % ROOMS.length].middle, ROOMS[k % ROOMS.length].id === 'choir' ? CHOIR : FLOOR, random() * 7), steer = 0;
    for (let t = 0; t < 2400; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, go(true, steer), [], []);
      const [u, v, y] = planOf(p);
      if (v < DOOR.at[1]) { assert.ok(Math.abs(u - MID) < 2.2, 'out through a wall at ' + say([u, v, y])); break; }
      assert.ok([...ROOMS, ...WAYS].some((q) => pointInPolygon(u, v, q.ring)), 'out through a wall at ' + say([u, v, y]));
      assert.ok(y > FLOOR - .05, 'under the floor at ' + say([u, v, y])); assert.ok(free(p), 'in a wall at ' + say([u, v, y]));
    }
  }
});

const building = (u, v) => pointInPolygon(u, v, OUTLINE) || (v < -39 && v > -48 && u > -7.9 && u < 24.1) || (v < -47.9 && v > -49.95 && Math.abs(u - MID) < 7.1);
test('8. the hill is cut out under every room, and nowhere outside the walls', () => {
  const each = (ring, f) => { const us = ring.map((q) => q[0]), vs = ring.map((q) => q[1]); for (let u = Math.min(...us) + .05; u < Math.max(...us); u += .4) for (let v = Math.min(...vs) + .05; v < Math.max(...vs); v += .4) if (pointInPolygon(u, v, ring)) f(u, v); };
  for (const { id, ring } of ROOMS) each(ring, (u, v) => assert.ok(house.dug.some((q) => pointInPolygon(u, v, q)), `a hill in ${id} at ${say([u, v])}`));
  for (const ring of house.dug) each(ring, (u, v) => assert.ok(building(u, v), `a hole in the ground at ${say([u, v])}`));
});

test('9. from the middle of every room there is no hole to see', () => {
  const holes = [];
  for (const r of ROOMS) for (let i = 0; i < 300; i++) {
    const y = 1 - (2 * (i + .5)) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s], o = [r.middle[0], (r.id === 'choir' ? CHOIR : FLOOR) + 1.7, r.middle[1]], hit = look(o, d), t = (DOOR.at[1] - o[2]) / d[2];
    if ((hit.t === Infinity || !hit.front) && !(t > 0 && Math.abs(o[0] + d[0] * t - MID) < DOOR.half + .1 && o[1] + d[1] * t < FLOOR + DOOR.height + .1)) holes.push(`${r.id} ${hit.name} at ${say(o.map((n, k) => n + d[k] * Math.min(hit.t, 60)))}`);
  }
  assert.deepEqual(holes.slice(0, 14), [], holes.length + ' holes');
});

test('10. nothing of the inside shows outside the walls or over the roofs', () => {
  const out = new Set();
  for (const [name, { position: p }] of solid) for (let k = 0; k < p.length; k += 3) {
    const [u, y, v] = [p[k], p[k + 1], p[k + 2]], nave = Math.abs(u - MID) < 9.4 && v < 41.6, inside = building(u, v);
    if (!(inside && (y < 23.9 || (nave && y < 29.5)))) out.add(`${name} ${say([u, y, v])}`);
  }
  assert.deepEqual([...out].slice(0, 8), [], out.size + ' points');
});

test('11. at least 7,290 square feet of stained glass', () => { assert.ok(drawn.glass / FEET ** 2 >= 7290, String(drawn.glass)); });

test('12. at most 120,000 triangles and 14 draw calls', () => {
  const triangles = solid.reduce((n, [, { position }]) => n + position.length / 9, 0);
  assert.ok(triangles <= 120000, triangles + ' triangles'); assert.ok(solid.length <= 14 - 2); // (the two leaves of the door)
});
