// node --test waterfront/driver-takeover/driver-takeover.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { TAKE, PATH, GRAVITY, seededOccupied, markOccupied, holding, enterTime, controlAt, reachWeight, pullPath, bodyAt, runPath, runStep } from './script.mjs';
import { TIMING, ENTER, layout, enterDoor } from '../driver-door/script.mjs';
import { placeShowCars, sportsNear } from '../sports-cars.mjs';

// The Riptide Spider's left door (riptide-spider.glb door_FL) and a seated hip beside it.
const spec = { driverSide: 'L', seat: [-0.365, 0.45, 0.2], doors: { L: { hinge: [-0.937762, 0.33, -0.602], openAngle: -1.1345, length: 1.05, beltY: 0.837, thickness: 0.2, sillY: 0.33 } } };
const lay = layout(spec, 'L');
const seat = { u: 0.365, y: 0.45, z: 0.2 };

test('about one sports car in three has a driver, by its seed, and the pick is stable', () => {
  let n = 0;
  for (let i = 0; i < 3000; i++) n += seededOccupied(Math.imul(i + 1, 0x9e3779b1) >>> 0) ? 1 : 0;
  assert.ok(n > 850 && n < 1150, String(n));
  assert.equal(seededOccupied(12345), seededOccupied(12345));
  const sports = { sports: true }, sedan = {};
  const cars = [{ model: sports, seed: 0 }, { model: sports, seed: 1 << 13 }, { model: sedan, seed: 0 }, { model: sports, seed: 0, show: true }, { model: sports, seed: 1 << 13, show: true, occupied: true }];
  const out = markOccupied(cars);
  assert.deepEqual(cars.map((v) => v.occupied), [true, false, undefined, false, true]);
  assert.equal(out.length, 2);
  // the present map's 18 sports cars that are not show cars: 6 have a driver
  const map = [1472985812, 3963318642, 2931143898, 162254203, 2487148299, 1849808603, 253982099, 2918028858, 840556268, 3142457333, 1846511108, 4289333163, 1695794152, 4099303474, 1200976359, 2988478622, 3788031248, 3889626194];
  assert.equal(map.filter(seededOccupied).length, 6);
});

test('of each pair of show cars the nearer one is empty and the next one is occupied', () => {
  const families = [{ id: 'a', sports: true, mass: 1 }, { id: 'b', sports: true, mass: 1 }];
  const cars = [10, 30, 50, 70].map((z, i) => ({ id: 'p' + i, model: { dimensions: { halfLength: 2, halfWidth: 1 } }, state: { x: 0, z: -z, heading: 0 }, seed: i }));
  const placed = placeShowCars(cars, [{ x: 0, z: 0, heading: 0 }], families);
  assert.deepEqual(placed.map((v) => [v.id, v.model.id, v.occupied]), [['p0', 'a', false], ['p1', 'b', true]]);
  // an occupied car is still found by the walker beside it
  placed[1].model.dimensions = { halfLength: 2, halfWidth: 1 };
  assert.equal(sportsNear(placed, { x: 2, z: -30 }), placed[1]);
});

test('the player waits behind the open door, then has control within 3.5 s', () => {
  assert.ok(TAKE.hold < ENTER.weightOn && TAKE.hold + TAKE.holdFor > TAKE.crest, 'the wait covers the pull');
  assert.equal(enterTime(0.3), 0.3);
  assert.equal(enterTime(TAKE.hold + 0.5), TAKE.hold);
  assert.ok(Math.abs(enterTime(TAKE.hold + TAKE.holdFor + 0.4) - (TAKE.hold + 0.4)) < 1e-9);
  assert.ok(holding(TAKE.hold + 0.1) && !holding(TAKE.hold - 0.01) && !holding(TAKE.hold + TAKE.holdFor));
  assert.ok(controlAt() <= 3.5, String(controlAt()));
  assert.ok(controlAt() <= 2.1 && controlAt(true) < controlAt(), String(controlAt()));
  // the door is on its stop before the driver starts to come out, and stays there through the pull
  assert.ok(enterDoor(TAKE.hold) > 0.9, String(enterDoor(TAKE.hold)));
  assert.ok(TAKE.doorCap < ENTER.close && Math.abs(enterDoor(TAKE.doorCap) - 1) < 1e-9);
  assert.ok(TAKE.grab >= TAKE.hold && TAKE.haul > TAKE.grab);
  // the hand is on the driver from the grab to the crest and is free again when the player moves on
  assert.ok(reachWeight(TAKE.grab) > 0.99 && reachWeight(TAKE.crest) > 0.99);
  assert.equal(reachWeight(TAKE.reach), 0);
  assert.ok(reachWeight(TAKE.hold + TAKE.holdFor) < 1e-9);
});

test('the path crosses the sill with room, flies a ballistic arc and lands clear of the door', () => {
  const p = pullPath(lay, seat);
  assert.ok(p);
  assert.ok(p.crest.y - p.sill >= PATH.sillClear - 1e-9);
  assert.ok(p.land.u - lay.uBody > 1.2 && p.land.z - p.tip.z >= PATH.doorClear - 1e-9, 'behind the door\'s rear edge');
  assert.ok(p.land.z < lay.zr, 'in front of the player waiting behind the opening');
  assert.ok(p.flight > 0.25 && p.flight < 0.6, String(p.flight));
  // the arc is a real one: constant horizontal speed, g downward
  const at = (t) => bodyAt(p, TAKE.crest + t).hips, dt = 0.01;
  for (const t of [0.05, 0.15, p.flight - 0.03]) {
    const a = at(t - dt), b = at(t), c = at(t + dt);
    assert.ok(Math.abs((c.y - 2 * b.y + a.y) / (dt * dt) + GRAVITY) < 1e-6);
    assert.ok(Math.abs((c.u - a.u) / (2 * dt) - p.v.u) < 1e-9);
  }
  const end = at(p.flight - 1e-9);
  assert.ok(Math.abs(end.u - p.land.u) < 1e-6 && Math.abs(end.y - p.land.y) < 1e-6);
  // while the hips are within the sill's width they are above it
  for (let T = TAKE.grab; T < p.tLand; T += 0.005) {
    const s = bodyAt(p, T);
    if (Math.abs(s.hips.u - lay.uBody) < 0.14) assert.ok(s.hips.y > p.sill + 0.2, T + ' ' + s.hips.y);
    assert.ok(s.hips.y > 0.2);
  }
});

test('the body moves without a jump from the seat to the run', () => {
  const p = pullPath(lay, seat);
  let last = bodyAt(p, 0);
  assert.equal(last.phase, 'seated');
  assert.deepEqual(last.hips, seat);
  const seen = new Set();
  for (let T = 0.005; T < p.tRun + 0.3; T += 0.005) {
    const s = bodyAt(p, T);
    seen.add(s.phase);
    const step = Math.hypot(s.hips.u - last.hips.u, s.hips.z - last.hips.z);
    assert.ok(step < 0.03, T.toFixed(3) + ' ' + s.phase + ' ' + step);
    for (const c of ['yaw', 'tilt', 'roll', 'seat']) assert.ok(Math.abs(s[c] - last[c]) < 0.06, T.toFixed(3) + ' ' + c);
    last = s;
  }
  assert.deepEqual([...seen], ['seated', 'grabbed', 'hauled', 'thrown', 'slide', 'down', 'rise', 'angry', 'run']);
  assert.ok(Math.abs(p.tRise - p.tLand - TAKE.down) < 1e-9, 'up after about a second and a half');
  assert.ok(bodyAt(p, p.tRest + 0.2).ground && !bodyAt(p, TAKE.crest + 0.1).ground && bodyAt(p, TAKE.crest + 0.1).air);
});

test('a blocked landing moves the path, and no room gives none (the car is then not taken)', () => {
  const open = pullPath(lay, seat);
  const moved = pullPath(lay, seat, (u, z) => !(Math.abs(u - open.land.u) < 0.01 && Math.abs(z - open.land.z) < 0.01));
  assert.ok(moved && (moved.land.u !== open.land.u || moved.land.z !== open.land.z));
  assert.equal(pullPath(lay, seat, () => false), null);
});

test('the run goes along the parked row and speeds up to a run', () => {
  const p = pullPath(lay, seat), pts = runPath(p, lay, 1).map((q) => ({ x: -q.u, z: q.z }));
  assert.ok(pts.every((q) => Math.abs(-q.x - (lay.uBody + PATH.runOut)) < 1e-9));
  let s = { x: -p.rest.u, z: p.rest.z, heading: Math.PI / 2, speed: 0, at: 0 };
  for (let i = 0; i < 240; i++) s = runStep(s, pts, 1 / 60);
  assert.ok(s.z > p.rest.z + 12, String(s.z));
  assert.ok(Math.abs(s.speed - PATH.runSpeed) < 1e-9);
  assert.ok(Math.abs(-s.x - (lay.uBody + PATH.runOut)) < 0.9, 'beside the parked row');
  // with the sidewalk on the car's other side: round the rear of the car, then along that side
  const uFar = -(lay.uBody + 1.55), round = runPath(p, lay, 1, { cross: { z: 3, u: uFar } }).map((q) => ({ x: -q.u, z: q.z }));
  let r = { x: -p.rest.u, z: p.rest.z, heading: Math.PI / 2, speed: 0, at: 0 }, crossedAt = null;
  for (let i = 0; i < 420; i++) { const was = r.x; r = runStep(r, round, 1 / 60); if (crossedAt === null && was < 0 && r.x >= 0) crossedAt = r.z; }
  assert.ok(crossedAt > 2.3 + 0.3, 'behind the car, not through it: ' + crossedAt);
  assert.ok(Math.abs(r.x - -uFar) < 0.5 && r.z > 15, JSON.stringify(r));
});

test('a parked car’s physics body cannot replace a driver model URL or the seated file', async t => {
  const { Scene } = await import('three');
  const { createDriverTakeover, civilianFile } = await import('./index.js');
  const { DAX_FILE } = await import('../occupants/roster.mjs');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return { ok: false, status: 404 }; // No GLB decoding needed for URL selection.
  });
  t.mock.method(console, 'warn', () => {});
  const takeover = createDriverTakeover({ scene: new Scene(), assetRoot: '/city-assets/' });
  const state = { x: 0, y: 0, z: 0, heading: 0 };
  for (const [id, body, expected] of [['pier3-parked:1:2', { mass: 1500 }, civilianFile(64)], ['race:dax', DAX_FILE, DAX_FILE]]) {
    const car = { id, occupied: true, seed: 64, state, body };
    const fig = takeover.seat(car);
    await fig.occ.ready;
    assert.equal(requests.at(-1), '/city-assets/' + expected);
    car.body = { mass: 1500 };
    assert.equal(takeover.seated()[0].file, expected);
    takeover.unseat(car);
  }
});
