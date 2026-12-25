import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { courseOf, createPhoneRace, DT, HZ, RULES } from './race.mjs';
import { RAIL, bends, besideRows, createRails, openings, railedWorld } from './rails.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { RACE_TUNES } from '../race/tune.mjs';

const read = (name) => fs.readFileSync(new URL('./data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
const { rows } = json('../looks/parked.json'), course = courseOf(data), { route } = course, ground = (x, z) => meshGroundHeight(data.world, x, z), curb = (x, z) => data.curbs.contact(x, z);
const rails = createRails(data, route, { parked: rows }), world = railedWorld(data.world, rails.buildings), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const WIDTH = { sedan: 1.99, 'compact-hatch': 1.89, 'utility-suv': 1.95 };

test('the rails run beside the whole course without a sharp corner', () => {
  assert.equal(bends(route).length, 7);
  for (const line of rails.sides) for (let i = 2; i < line.length; i++) {
    const [a, b, c] = [line[i - 2], line[i - 1], line[i]];
    if (b.s < 25 || b.s > course.finish + 60) continue;
    const turn = Math.abs(wrap(Math.atan2(c.x - b.x, b.z - c.z) - Math.atan2(b.x - a.x, a.z - b.z)));
    assert.ok(turn < .27, `${(turn * 57.3).toFixed(0)} degrees at ${b.s.toFixed(0)} m`);
  }
});

test('the street is free between them, and closed on both sides', () => {
  for (let s = 30; s < course.finish + 100; s += 3) {
    const p = route.at(s);
    assert.ok(!circleBlocked(world, p.x, p.z, 2.4), `the race line at ${s} m`);
    if (bends(route).some((c) => s > c.a - 16 && s < c.b + 16)) continue; // (there the street itself goes on to one side)
    for (const side of [-1, 1]) { let shut = false; for (let d = 2.5; d < 18 && !shut; d += .5) { const q = route.at(s, side * d); shut = circleBlocked(world, q.x, q.z, .3); } assert.ok(shut, `${side} at ${s} m`); }
  }
});

test('every parked car stands behind the rail, close to it', () => {
  for (const { side, cars } of rows) for (const car of cars) {
    const at = data.route.nearest(car.x, car.z), out = side * at.d - WIDTH[car.model] / 2, rail = data.route.street(at.s).width / 2 - RAIL.row;
    assert.ok(out > rail && out < rail + .3, `${car.x}, ${car.z}: ${out} beside ${rail}`);
    assert.ok(circleBlocked(world, car.x, car.z, .3));
  }
  assert.equal(besideRows(route, rows).street(rows[0].from + 5).width, 14.5 - 2 * RAIL.row);
  assert.equal(besideRows(route, rows).street(2400).width, route.street(2400).width);
});

test('a car that drives into a rail slides along it and goes on', () => {
  const tune = RACE_TUNES.riptide, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], feel = { grip: 1, drag: 0, soft: 0, wheelDrag: null, wheels };
  for (let s = 90; s < 4400; s += 170) for (const side of [-1, 1]) {
    if (bends(route).some((c) => s > c.a - 70 && s < c.b + 5)) continue;
    const p = route.at(s, side * 2);
    let car = { ...makeCar(p.x, p.z, p.heading + side * .16, ground(p.x, p.z)), speed: 34 }, springs = restingSuspension(wheelSupports(car, curb)), least = 34, touched = false;
    for (let i = 0; i < 1.6 * HZ; i++) {
      const next = stepCarBody({ world, car, input: { throttle: 1, brake: 0, steer: 0, actions: 0 }, obstacles: [], contacts: [], suspension: springs, limits: carLimits(car, springs, wheels, 0, { manual: true, tune }), roadFeel: feel, tireHeight: curb, dt: DT, player: true });
      car = next.car; springs = next.suspension; least = Math.min(least, car.speed); touched ||= car.sinceContact === 0;
    }
    const at = route.nearest(car.x, car.z, s + 50);
    assert.ok(touched && least > 25 && at.s > s + 40, `${side} at ${s} m: ${least.toFixed(1)} m/s, ${(at.s - s).toFixed(0)} m`);
  }
});

test('a driver who never brakes gets round every corner', () => {
  const race = createPhoneRace(data, { seed: 1, cars: 2, parked: rows });
  race.start();
  let still = 0, longest = 0, backs = 0;
  for (let i = 0; i < HZ * 200 && race.phase !== 'done'; i++) {
    race.step({ ...race.autopilot({ boost: false }), brake: 0, throttle: 1 });
    backs += race.events.filter((e) => e.type === 'back').length;
    still = race.phase === 'race' && race.seconds > 5 && race.car.speed < 4 ? still + 1 : 0; longest = Math.max(longest, still);
  }
  assert.equal(race.phase, 'done');
  // (a crash at 100 mph costs him: he rolls over, stands up after RULES.roll and needs a moment to be on his way)
  assert.ok(race.seconds < 175 && longest < (RULES.roll + .6) * HZ && backs === 0, `${race.seconds.toFixed(0)} s, ${(longest * DT).toFixed(1)} s still, ${backs} times put back`);
});

test('race barriers close the cross streets, stand round the outside of the corners, and show the rail where it leaves the curb', () => {
  const { places } = rails, gaps = openings(data), { segments } = data.curbs;
  assert.ok(places.length > 700 && places.length < 900 && places.filter((p) => p.corner).length > 50);
  const toCurb = (p) => segments.reduce((least, { a, b }) => { const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.min(least, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t)); }, Infinity);
  for (const p of places) {
    const at = route.nearest(p.x, p.z), side = Math.sign(at.d);
    if (at.s < 30 || at.s > course.finish) continue;
    assert.ok(p.corner || gaps[side < 0 ? 0 : 1].some(([a, b]) => at.s > a - 6 && at.s < b + 6) || toCurb(p) > RAIL.near - .1, `${at.s.toFixed(0)} m`);
    if (p.corner) assert.equal(p.turn, side < 0 ? 1 : -1); else assert.equal(p.side, -side);
  }
  // no wall that nobody sees: where the rail runs through the open street, away from curb and parked cars, a barrier stands
  rails.sides.forEach((line, k) => { for (const p of line) {
    if (p.s < 30 || p.s > course.finish - 5 || p.arc || toCurb(p) < RAIL.off || rows.some((row) => row.side === (k ? 1 : -1) && p.s > row.from - 40 && p.s < row.to + 40)) continue;
    assert.ok(places.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 5), `${k ? 'right' : 'left'} at ${p.s.toFixed(0)} m`);
  } });
});
