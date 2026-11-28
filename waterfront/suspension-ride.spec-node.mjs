import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBodyFilter, wheelTravel } from './driving-pose.mjs';
import { makeCar } from '../src/sim/car.ts';
import { restingSuspension, stepCurb, wheelSupports } from './suspension.mjs';
import { prepareWorld } from './world.mjs';
import { advanceCab, spawnCab, tourInput, DT } from './journey.mjs';

const flat = () => 0;
// 50 mph north on a plane whose height the test sets each tick, as src/sim/car.ts
// sets car.y from the terrain lattice.
function drive(height, { contact = flat, grounded = () => true, ticks = 120 } = {}) {
  let s = restingSuspension(),
    before = { ...makeCar(0, 0, 0), speed: 22.35 };
  const log = [];
  for (let i = 1; i <= ticks; i++) {
    const car = { ...before, z: before.z - before.speed * DT, y: height(i), grounded: grounded(i) };
    ({ suspension: s } = stepCurb(car, s, contact, DT, before));
    log.push({ plane: car.y, body: car.y + s.offset, s });
    before = car;
  }
  return log;
}
const accel = (v, i) => (v[i + 1] - 2 * v[i] + v[i - 1]) / DT ** 2;

test('a terrain facet edge reaches the body as a smooth change, without lag on the new grade', () => {
  // The plane starts to climb at 0.5 m/s at tick 30: a 30 m/s² one-tick jolt if followed rigidly.
  const log = drive((i) => Math.max(0, i - 30) * 0.5 * DT);
  const plane = log.map((l) => l.plane),
    body = log.map((l) => l.body);
  const jolt = (v) => Math.max(...v.slice(1, -1).map((_, i) => Math.abs(accel(v, i + 1))));
  assert(jolt(plane) > 29);
  assert(jolt(body) < 0.35 * jolt(plane));
  assert(Math.abs(log[90].s.offset) < 1e-3, 'steady grade, no lag');
  assert(Math.min(...body.slice(30).map((b, i) => b - plane[30 + i])) > -0.025, 'separation peaks at 0.84 Δv / ω, 1.9 cm');
  for (const { s } of log) assert(s.normalLoad.every((n) => Math.abs(n - 1) < 1e-9) && s.groundedWheels === 4);
});

test('springs, tire loads and curb strikes are the same on faceted and flat plane', () => {
  // A 10 cm strip across the road, met by the front tires and then the rear tires.
  const strip = (x, z) => (z < -6 && z > -6.6 ? 0.1 : 0);
  const facets = (i) => 0.04 * Math.abs(((i % 24) - 12) / 12);
  const a = drive(flat, { contact: strip }),
    b = drive(facets, { contact: strip });
  assert(Math.max(...a.map((l) => l.s.impact)) > 0.1);
  a.forEach((l, i) => {
    const m = b[i].s;
    l.s.normalLoad.forEach((n, w) => assert(Math.abs(n - m.normalLoad[w]) < 1e-9));
    l.s.wheels.forEach((h, w) => assert(Math.abs(h - m.wheels[w]) < 1e-9));
    assert.equal(l.s.groundedWheels, m.groundedWheels);
    assert(Math.abs(l.s.impact - m.impact) < 1e-9);
  });
});

test('airborne and placement changes of the plane stay rigid', () => {
  // In the air the body moves with the plane as before; a 0.3 m one-tick placement
  // step moves the body at once except for a bounded, settling part.
  const air = drive((i) => (i > 30 && i < 50 ? (i - 30) * 0.05 : 0), { grounded: (i) => i <= 30 || i >= 60, ticks: 180 });
  for (const { s } of air.slice(30, 59)) {
    assert(Math.abs(s.offset) < 1e-12);
    assert.deepEqual(s.normalLoad, [0, 0, 0, 0]);
    assert.equal(s.groundedWheels, 0);
    assert.equal(s.traction, 0);
    assert(s.wheels.every(h => h >= -.115 && h < 0));
  }
  assert.equal(air.at(-1).s.groundedWheels, 4);
  assert(Math.abs(air.at(-1).s.offset) < .001);
  const step = drive((i) => (i >= 30 ? 0.3 : 0));
  const lag = step.map((l) => l.s.offset);
  assert(Math.min(...lag) > -0.08 && Math.max(...lag) < 0.02);
  assert(step[29].body > 0.22);
  assert(Math.abs(lag.at(-1)) < 1e-3);
});

test('route B, the real North Piers Embarcadero at 50 mph: the body does not shake with the terrain lattice', () => {
  const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
  const json = (f) => JSON.parse(read(f + '.json'));
  const { world, route } = prepareWorld(read('world.colliders.bin'), json('roads'), json('boundary'));
  let car = { ...spawnCab(world, route, 300), speed: 51 * 0.44704 },
    s = restingSuspension(wheelSupports(car, flat));
  const plane = { y: [], pitch: [], roll: [] },
    body = { y: [], pitch: [], roll: [] };
  for (let tick = 0; tick < 1800; tick++) {
    const pos = route.nearest(car.x, car.z);
    if (pos.s > 928) break;
    const before = car;
    car = advanceCab(world, car, tourInput(route, car, pos, null, 51 * 0.44704), [], [], s.traction);
    ({ car, suspension: s } = stepCurb(car, s, flat, DT, before));
    if (pos.s < 470) continue;
    plane.y.push(car.y), plane.pitch.push(car.pitch), plane.roll.push(-car.roll);
    body.y.push(car.y + s.offset), body.pitch.push(car.pitch + s.pitch), body.roll.push(s.roll - car.roll);
    assert(Math.abs(s.offset) < 0.06 && Math.abs(s.pitch) < 0.04 && Math.abs(s.roll) < 0.06);
    assert(car.speed > 21 && s.groundedWheels === 4);
  }
  assert(plane.y.length > 1100);
  const jerk = (v) =>
    Math.sqrt(
      v.slice(3).reduce((a, x, i) => a + ((x - 3 * v[i + 2] + 3 * v[i + 1] - v[i]) / DT ** 3) ** 2, 0) /
        (v.length - 3),
    );
  for (const k of ['y', 'pitch', 'roll']) assert(jerk(body[k]) < 0.35 * jerk(plane[k]), k);
});

test('wheel travel stays inside the fender at takeoff, full droop and bump compression', () => {
  const filter = createBodyFilter();
  const car = { speed: 20, y: 0, pitch: 0, roll: 0, grounded: true };
  const springs = restingSuspension();
  filter.apply(car, springs, DT);
  const air = { ...car, y: 1.2, pitch: .18, roll: -.09, grounded: false };
  const pose = filter.apply(air, springs, DT);
  assert(Math.abs(pose.offset) < 1e-12 && pose.pitch === 0 && pose.roll === 0);
  for (const arch of [.20, .35, .42, .51]) {
    assert.equal(wheelTravel(-.5, arch, .97), -.115);
    assert.equal(wheelTravel(.9, arch, .97), .11);
    assert.equal(wheelTravel(arch, arch, .97), 0);
  }
});
