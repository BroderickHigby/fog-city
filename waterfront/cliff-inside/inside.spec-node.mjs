// The pass or fail tests of the Cliff House's inside (EVALS.md, tests 1 to 11). The shared ones are in
// ../interiors/walk-in.evals.mjs; the Baths and the veranda keep their own in ../sutro-baths/.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { CLIFF, sutroExterior, sutroWorld } from '../sutro-baths/site.mjs';
import { cliffHouse as house } from './house.mjs';
import { DOORS, LIFT, ROOMS, STAIRS, TOUR, TOWER, WAYS, WINDOWS } from './plan.mjs';
import { drawRooms } from './shape.mjs';

const { world } = await loadRaceCity();
const feet = house.footWorld(sutroWorld(sutroExterior(world))), { toWorld, toPlan } = house, Y = CLIFF.y;
const planOf = (p) => [...toPlan(p.x, p.z), p.y - Y], say = (q) => q.map((n) => n.toFixed(2)).join(' ');
const roomAt = (u, v, y) => ROOMS.findLast((r) => y > r.floor - .3 && y < r.ceiling && r.rings.some((ring) => pointInPolygon(u, v, ring)));
const free = (p) => !circleBlockedBand(feet, p.x, p.z, FOOT.radius - .02, p.y + ROOF_STEP_M, p.y + FOOT.height);
const go = (sprint, steer = 0) => ({ steer, throttle: 1, brake: sprint ? 1 : 0, actions: 0 });
const put = (u, v, y, heading = 0) => { const [x, z] = toWorld(u, v); return makeFoot(x, Y + y, z, heading); };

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

for (const sprint of [false, true]) test(`1. from the avenue up the steps, through every room and out, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const seen = new Set(), p = walk(street(), TOUR.slice(1), sprint, (p, u, v, y) => { const r = roomAt(u, v, y); if (r) seen.add(r.id); assert.ok(free(p), 'in a wall at ' + say([u, v, y])); });
  assert.deepEqual(ROOMS.filter((r) => !r.byLift && !seen.has(r.id)).map((r) => r.id), []);
  assert.ok(!roomAt(...planOf(p)));
});

test('2. a stair hall, a dining room, a parlor and a gallery; a landing and a sitting room; the tower room', () => {
  assert.deepEqual(ROOMS.map((r) => r.id), ['hall', 'dining', 'parlor', 'gallery', 'landing', 'sitting', 'tower']);
});

test('3. out by the ocean door, around the veranda and in by the street door', () => {
  const p = walk(put(-7.9, 0, .21), [[-12.6, 0], [-15.2, 0], [-15.2, 23.4], [15.2, 23.4], [15.2, 0], [12.4, 0], [10.4, 0]], false);
  assert.equal(roomAt(...planOf(p)).id, 'hall');
});

test('4. each flight takes under 4 s at a sprint, without a stop', () => {
  for (const { from, to } of STAIRS) for (const [a, b] of [[from, to], [to, from]]) {
    let p = { ...put(a[0] + Math.sign(a[0] - b[0]) * .8, a[1], a[2], 0), speed: FOOT.sprint }, ticks = 0;
    const [x, z] = toWorld(b[0], b[1]);
    p.heading = Math.atan2(x - p.x, p.z - z);
    while (Math.hypot(x - p.x, z - p.z) > .4) {
      const q = stepFoot(feet, p, go(true), [], []);
      assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .02, 'a stop at ' + say(planOf(q)));
      p = q; assert.ok(++ticks < 240, 'too slow');
    }
    assert.ok(Math.abs(p.y - Y - b[2]) < .4);
  }
});

test('5. 60 walkers sprint about for 40 s: the only ways out are the two doors', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, spots = [...ROOMS, { middle: [-7.9, 17.5], floor: .21 }, { middle: [-7.9, -17.5], floor: .21 }];
  for (let k = 0; k < 60; k++) {
    const r = spots[k % spots.length];
    let p = put(...r.middle, r.floor, random() * 7), steer = 0, was = r.middle;
    for (let t = 0; t < 2400; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, go(true, steer), [], []);
      const [u, v, y] = planOf(p);
      if (!roomAt(u, v, y) && !WAYS.some((w) => Math.abs(y - w.floor) < .3 && pointInPolygon(u, v, w.ring))) { assert.ok(DOORS.some((d) => Math.hypot(u - d.at[0], v - d.at[1]) < 2), `out through a wall at ${say([...was, y])}`); break; }
      assert.ok(y > .15, 'under the floor at ' + say([u, v, y])); was = [u, v];
    }
  }
});

test('6. at least 8 windows of the dining room and of the sitting room show the open ocean', () => {
  for (const id of ['dining', 'sitting']) {
    const r = ROOMS.find((q) => q.id === id), eye = [r.middle[0], r.floor + 1.7, r.middle[1]];
    const sea = WINDOWS.filter((w) => w.bottom > r.floor && w.top < r.ceiling && w.out[0] < -.5 && r.rings.some((ring) => pointInPolygon(w.at[0] - w.out[0] * .1, w.at[1] - w.out[1] * .1, ring))).filter((w) => {
      // from a step in front of the window, past the railing, 300 m out over the water
      const [u, v] = [w.at[0] - w.out[0] * 1.5, w.at[1] - w.out[1] * 1.5];
      for (let d = 8; d < 300; d += 4) { const [x, z] = toWorld(u - d, v), y = Y + eye[1]; if (surfaceHeight(feet, x, z, 500) > y || circleBlockedBand(feet, x, z, .1, y - .1, y + .1)) return false; }
      return true;
    });
    assert.ok(sea.length >= 8, `${id}: ${sea.length}`);
  }
});

const drawn = drawRooms(), solid = Object.entries(drawn.parts).filter(([name]) => name !== 'glass');
const FACES = solid.flatMap(([name, { position: p }]) => Array.from({ length: p.length / 9 }, (_, i) => ({ name, p: Array.from(p.slice(i * 9, i * 9 + 9)) })));
/** The first surface on a line and whether it shows its front: Moeller and Trumbore, over all faces. */
function look(o, d) {
  let best = { t: Infinity, front: true, name: null };
  for (const { name, p } of FACES) {
    const e1 = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], e2 = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-9) continue;
    const s = [o[0] - p[0], o[1] - p[1], o[2] - p[2]], a = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
    if (a < 0 || a > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], b = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (b < 0 || a + b > 1) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    // (a front and a back at one distance: the front is what is drawn)
    if (t > 1e-3 && (t < best.t - .004 || (t < best.t + .004 && det > 0 && !best.front))) best = { t, front: det > 0, name };
  }
  return best;
}
const open = (o, d, far) => [...WINDOWS, ...DOORS.map((t) => ({ at: t.at, out: t.out, half: t.half, bottom: .2, top: .21 + t.height }))].some((w) => {
  const k = d[0] * w.out[0] + d[2] * w.out[1];
  if (k < 1e-6) return false;
  const t = ((w.at[0] - o[0]) * w.out[0] + (w.at[1] - o[2]) * w.out[1]) / k, along = (o[0] + d[0] * t - w.at[0]) * -w.out[1] + (o[2] + d[2] * t - w.at[1]) * w.out[0], y = o[1] + d[1] * t;
  return t > 0 && t < far + .3 && Math.abs(along) < w.half + .02 && y > w.bottom - .02 && y < w.top + .02;
});

test('8. from the middle of every room there is no hole to see', () => {
  const holes = [];
  for (const r of ROOMS) for (let i = 0; i < 300; i++) {
    const y = 1 - (2 * (i + .5)) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s], o = [r.middle[0], r.floor + 1.7, r.middle[1]];
    const hit = look(o, d);
    if ((hit.t === Infinity || !hit.front) && !open(o, d, hit.t)) holes.push(`${r.id} ${hit.name} at ${say(o.map((n, k) => n + d[k] * Math.min(hit.t, 30)))}`);
  }
  assert.deepEqual(holes.slice(0, 12), [], holes.length + ' holes');
});

test('9. nothing of the inside shows on the outside of the walls', () => {
  const corner = (u, v) => Math.max(Math.abs(Math.abs(u) - 10.99), Math.abs(Math.abs(v) - 19.58), (Math.abs(Math.abs(u) - 10.99) + Math.abs(Math.abs(v) - 19.58)) / Math.SQRT2) < 2.56;
  const out = new Set();
  for (const { name, p } of FACES) for (let k = 0; k < 9; k += 3) {
    const u = p[k], y = p[k + 1], v = p[k + 2];
    const ok = y > 12 ? Math.abs(u) < 4.86 && Math.abs(v) < 5.2 && y < 20.5 : y < 7.95 && ((Math.abs(u) < 12.01 && Math.abs(v) < 21.01) || corner(u, v) || (Math.abs(u) < 14.02 && Math.abs(v) < 3.63));
    if (!ok) out.add(`${name} ${say([u, y, v])}`);
  }
  assert.deepEqual([...out].slice(0, 8), []);
});

test('10. the lift goes to the tower room and back, and no walker falls from it', () => {
  for (const s of LIFT) { const [x, z] = toWorld(...s.at), y = Y + s.floor; assert.ok(Math.abs(surfaceHeight(feet, x, z, y) - y) < .02 && free({ x, y, z }), s.name); }
  assert.equal(new Set(WINDOWS.filter((w) => w.bottom > TOWER).map((w) => String(w.out))).size, 4);
  for (let a = 0; a < 6.28; a += .2) { let p = put(0, 2.9, TOWER, a); for (let t = 0; t < 600; t++) p = stepFoot(feet, p, go(true), [], []); assert.ok(Math.abs(p.y - Y - TOWER) < .02); }
});

test('11. at most 60,000 triangles and 12 draw calls', () => {
  const triangles = Object.values(drawn.parts).reduce((n, { position }) => n + position.length / 9, 0);
  assert.ok(triangles <= 60000, triangles + ' triangles'); assert.ok(Object.keys(drawn.parts).length <= 12 - 2); // (two door leaves' materials)
});

