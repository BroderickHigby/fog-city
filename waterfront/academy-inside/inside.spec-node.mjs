// The pass or fail tests of the Academy's inside (EVALS.md, tests 1 to 11). The shared ones (camera, cars, doors) are in
// ../interiors/walk-in.evals.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { createLifts } from '../interiors/lift.mjs';
import { sightLines } from '../interiors/sight.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { academyHouse as house } from './house.mjs';
import { DECK, DOMES, DOOR, FLOOR, GLASS, HIGH, LIFT, PIAZZA, RAMP, ROOF, ROOMS, TOP_DECK, TOUR, TREETOPS, WAYS, WHALE, climb } from './plan.mjs';
import { drawRooms, mound } from './shape.mjs';

const { world } = await loadRaceCity(), feet = house.footWorld(world), { toWorld, toPlan } = house, FEET = .3048;
const base = (() => { const [x, z] = toWorld(0, 0); return surfaceHeight(feet, x, z, 500) - FLOOR; })();
const planOf = (p) => [...toPlan(p.x, p.z), p.y - base], say = (q) => q.map((n) => n.toFixed(2)).join(' ');

const roomAt = (u, v, y) => ROOMS.findLast((r) => y < 9 && pointInPolygon(u, v, r.ring)); // (the spheres stand in the hall)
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

for (const sprint of [false, true]) test(`1. from the porch through every room, up to the treetops and out, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const seen = new Set(), p = walk(street(), TOUR.slice(1), sprint, (p, u, v, y) => { const r = roomAt(u, v, y); if (r) seen.add(r.id); assert.ok(free(p), 'in a wall at ' + say([u, v, y])); });
  assert.deepEqual(ROOMS.filter((r) => !seen.has(r.id)).map((r) => r.id), []);
  assert.ok(!roomAt(...planOf(p)));
});

test('2. a hall, the whale hall, the African Hall, the aquarium, the planetarium and the rainforest', () => {
  assert.deepEqual(ROOMS.filter((r) => r.middle).map((r) => r.id), ['hall', 'whales', 'africa', 'aquarium', 'planetarium', 'rainforest']);
});

const drawn = drawRooms(), solid = Object.entries(drawn.parts).filter(([name]) => name !== 'glass');
const look = sightLines(solid.map(([name, { position }]) => ({ name, position })));

test('3. the spheres and the whale have their true sizes, and the sky is over the piazza', () => {
  for (const d of Object.values(DOMES)) assert.ok((2 * d.r) / FEET >= 75 && (2 * d.r) / FEET <= 90, (2 * d.r) / FEET + ' ft');
  assert.ok(WHALE.long / FEET >= 80 && WHALE.long / FEET <= 90);
  for (const u of [-8, 0, 8]) for (const v of [-6, 2, 10]) assert.equal(look([u + .1, FLOOR + 2, v + .1], [0, 1, 0]).t > 30, true, `something hangs over ${[u, v]}`);
  assert.ok(PIAZZA[2] - PIAZZA[0] >= 20);
});

test('4. the ramp: to the treetops at a sprint in less than 15 s, down again, and nobody falls from it', () => {
  const way = climb();
  for (const line of [way, [...way].reverse()]) {
    let p = { ...put(...line[0], line === way ? FLOOR : TREETOPS), speed: FOOT.sprint }, ticks = 0;
    for (const [u, v] of line.slice(1)) { const [x, z] = toWorld(u, v); while (Math.hypot(x - p.x, z - p.z) > .5) { const q = stepFoot(feet, { ...p, heading: Math.atan2(x - p.x, p.z - z) }, go(true), [], []); assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .01, 'a stop at ' + say(planOf(q))); p = q; assert.ok(++ticks < 900, 'too slow'); } }
    assert.ok(Math.abs(p.y - base - (line === way ? TREETOPS : FLOOR)) < .3, say(planOf(p)));
  }
  assert.ok((TREETOPS - FLOOR) / FEET >= 26);
  const [cu, cv] = RAMP.at, steps = climb(12).slice(3);
  for (const [k, [u, v]] of steps.entries()) for (let a = 0; a < 6.28; a += .5) {
    const height = RAMP.from + ((RAMP.to - RAMP.from) * (k + 3)) / 12; let p = put(u, v, height, a), last = height;
    for (let t = 0; t < 240; t++) { p = stepFoot(feet, p, { ...go(true), actions: t % 50 < 3 ? 1 : 0 }, [], []); const q = planOf(p); assert.ok(q[2] > last - .5, 'fell from the ramp at ' + say(q)); if (p.grounded) last = q[2]; assert.ok(Math.hypot(q[0] - cu, q[1] - cv) < 13); }
  }
});

test('5. the lift: floor, treetops, living roof, floor; nobody falls from the roof', () => {
  const lifts = createLifts([house], world); let p = put(...LIFT[0].at, FLOOR);
  for (const stop of [LIFT[1], LIFT[2], LIFT[0]]) {
    let there = null; for (let t = 0; t < 200 && !there; t++) there = lifts.step(1 / 60, { ...p, grounded: true })?.foot ?? null;
    assert.ok(there && Math.abs(there.y - base - stop.floor) < .02, stop.name);
    p = makeFoot(there.x, there.y, there.z, there.heading); for (let t = 0; t < 90; t++) lifts.step(1 / 60, p);
    for (let t = 0; t < 50; t++) p = stepFoot(feet, p, go(false), [], []);
    const [u, v, y] = planOf(p); assert.ok(Math.hypot(u - stop.at[0], v - stop.at[1]) > 1.4 && Math.abs(y - stop.floor) < .3, `out of the car at ${stop.name}: ${say([u, v, y])}`);
    lifts.step(1 / 60, p); p = put(...stop.at, stop.floor);
  }
  for (let a = 0; a < 6.28; a += .2) { let q = put(3, 17.5, DECK, a); for (let t = 0; t < 400; t++) q = stepFoot(feet, q, { ...go(true), actions: t % 60 < 3 ? 1 : 0 }, [], []); const [u, v] = planOf(q); assert.ok(pointInPolygon(u, v, TOP_DECK), 'off the roof at ' + say(planOf(q))); }
});

test('6. 60 walkers sprint about for 40 s: the only way out is the street door', () => {
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, spots = ROOMS.filter((r) => r.middle).map((r) => (r.id === 'whales' ? [-59, -14] : r.id === 'africa' ? [47, -27] : r.id === 'planetarium' ? [-25.8, 2] : r.middle));
  for (let k = 0; k < 60; k++) {
    let p = put(...spots[k % spots.length], FLOOR, random() * 7), steer = 0;
    for (let t = 0; t < 2400; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, go(true, steer), [], []);
      const [u, v, y] = planOf(p);
      if (v < DOOR.at[1]) { assert.ok(Math.abs(u) < 2.2, 'out through a wall at ' + say([u, v, y])); break; }
      assert.ok([...ROOMS, ...WAYS].some((q) => pointInPolygon(u, v, q.ring)), 'out through a wall at ' + say([u, v, y]));
      assert.ok(y > FLOOR - .05, 'under the floor at ' + say([u, v, y])); assert.ok(free(p), 'in a wall at ' + say([u, v, y]));
    }
  }
});

/** Out through the front glass or the roof of the piazza? */
const open = (o, d) => {
  const t = (GLASS - o[2]) / d[2], y = o[1] + d[1] * t, u = o[0] + d[0] * t; if (t > 0 && u > -74 && u < 29.5 && y > FLOOR - .2 && y < HIGH + .5) return true;
  const s = (ROOF - o[1]) / d[1], a = o[0] + d[0] * s, b = o[2] + d[2] * s; return s > 0 && a > PIAZZA[0] - .6 && a < PIAZZA[2] + .6 && b > PIAZZA[1] - .6 && b < PIAZZA[3] + .6;
};
test('8. from the middle of every room there is no hole to see', () => {
  const holes = [];
  for (const r of ROOMS.filter((q) => q.middle)) for (let i = 0; i < 300; i++) {
    const m = r.id === 'planetarium' ? [-25.6, 2] : r.id === 'whales' ? [-55, -12] : r.middle, y = 1 - (2 * (i + .5)) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s], o = [m[0], FLOOR + 1.7, m[1]], hit = look(o, d);
    if ((hit.t === Infinity || !hit.front) && !open(o, d)) holes.push(`${r.id} ${hit.name} at ${say(o.map((n, k) => n + d[k] * Math.min(hit.t, 60)))}`);
  }
  assert.deepEqual(holes.slice(0, 14), [], holes.length + ' holes');
});

test('9. nothing of the inside shows over the living roof or outside the walls, but the deck', () => {
  const out = new Set(), [[u0, v0], , [u1, v1]] = TOP_DECK;
  for (const [name, { position: p }] of solid) for (let k = 0; k < p.length; k += 3) {
    const [u, y, v] = [p[k], p[k + 1], p[k + 2]], roof = Math.max(...Object.entries(DOMES).map(([id, d]) => mound(id, Math.hypot(u - d.at[0], v - d.at[1]))));
    const ok = (u > -74.2 && u < 75.6 && v > -39.6 && v < 46 && (y < roof || (y < ROOF + .7 && u > PIAZZA[0] - .1 && u < PIAZZA[2] + .1 && v > PIAZZA[1] - .1 && v < PIAZZA[3] + .1))) || (u > u0 - .1 && u < u1 + .1 && v > v0 - .1 && v < v1 + .1 && y < DECK + 3.2) || (Math.abs(u) < 9.2 && v > -41.8 && v < GLASS && y < 4.3);
    if (!ok) out.add(`${name} ${say([u, y, v])}`);
  }
  assert.deepEqual([...out].slice(0, 8), [], out.size + ' points');
});

test('10. at most 130,000 triangles and 14 draw calls', () => {
  const triangles = Object.values(drawn.parts).reduce((n, { position }) => n + position.length / 9, 0);
  assert.ok(triangles <= 130000, triangles + ' triangles'); assert.ok(Object.keys(drawn.parts).length <= 14 - 6); // (the door's leaves, and what moves)
});
