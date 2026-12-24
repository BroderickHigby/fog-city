import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { courseOf, createPhoneRace, DT, HZ } from './race.mjs';
import { ROW, besideRows, rowWall, withBuildings } from './parked-walls.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { RACE_TUNES } from '../race/tune.mjs';

const read = (name) => fs.readFileSync(new URL('./data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
const { rows } = json('../looks/parked.json'), { route } = courseOf(data), ground = (x, z) => meshGroundHeight(data.world, x, z), curb = (x, z) => data.curbs.contact(x, z);
const world = withBuildings(data.world, rows.map((row, i) => rowWall(row, route, ground, i)));
const WIDTH = { sedan: 1.99, 'compact-hatch': 1.89, 'utility-suv': 1.95 };

test('every parked car stands behind the wall of its row, close to it', () => {
  for (const { side, from, cars } of rows) for (const car of cars) {
    const at = route.nearest(car.x, car.z, from), out = side * at.d - WIDTH[car.model] / 2, wall = route.street(at.s).width / 2 - ROW.wide;
    assert.ok(out > wall && out < wall + .3, `${car.x}, ${car.z}: ${out} beside ${wall}`);
    assert.ok(circleBlocked(world, car.x, car.z, .3));
  }
  const p = route.at(rows[0].from + 10, rows[0].side * 7);
  assert.ok(circleBlocked(world, p.x, p.z, .05) && !circleBlocked(data.world, p.x, p.z, .05), 'the world it was made from has no rows');
});

/** Drive from metre `s`, `out` metres from the middle toward the row, the nose `turn` radians toward it. Returns the slowest speed and the end. */
function drive(row, s, out, turn, speed, seconds) {
  const p = route.at(s, row.side * out), heading = p.heading + row.side * turn, tune = RACE_TUNES.riptide, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], feel = { grip: 1, drag: 0, soft: 0, wheelDrag: null, wheels };
  let car = { ...makeCar(p.x, p.z, heading, ground(p.x, p.z)), speed }, springs = restingSuspension(wheelSupports(car, curb)), least = speed, touched = false;
  for (let i = 0; i < seconds * HZ; i++) {
    const next = stepCarBody({ world, car, input: { throttle: 1, brake: 0, steer: 0, actions: 0 }, obstacles: [], contacts: [], suspension: springs, limits: carLimits(car, springs, wheels, 0, { manual: true, tune }), roadFeel: feel, tireHeight: curb, dt: DT, player: true });
    car = next.car; springs = next.suspension; least = Math.min(least, car.speed); touched ||= car.sinceContact === 0;
  }
  return { least, touched, at: route.nearest(car.x, car.z, s) };
}

test('a car that drives into a row slides along it and goes on', () => {
  for (const row of rows) {
    const s = row.from + 4, { least, touched, at } = drive(row, s, 5, .14, 34, 1.2);
    assert.ok(touched && least > 27, `${row.side} ${row.from}: ${least}`);
    assert.ok(at.s > s + 30, `${row.side} ${row.from}: ${at.s - s} m`);
  }
});

test('a car in the free parking lane is led round the first parked car', () => {
  const free = (row) => { for (let s = row.from - 26; s < row.from; s++) { const p = route.at(s, row.side * 7.9); if (circleBlocked(data.world, p.x, p.z, .1)) return false; } return true; };
  assert.ok(rows.filter(free).length > 6);
  for (const row of rows.filter(free)) {
    const s = row.from - 24, { least, touched, at } = drive(row, s, 6.9, 0, 30, 2);
    assert.ok(touched && least > 22, `${row.side} ${row.from}: ${least}`);
    assert.ok(at.s > row.from + 15 && row.side * at.d < 9 - ROW.wide, `${row.side} ${row.from}: ${at.s} ${at.d}`);
  }
});

test('the street is narrower between the rows, and only there', () => {
  const beside = besideRows(route, rows), wide = route.street(3000).width;
  assert.equal(beside.street(rows[0].from + 5).width, wide - 2 * ROW.wide);
  assert.equal(beside.street(500).width, route.street(500).width);
  assert.equal(beside.street(3160).width, route.street(3160).width);
});

test('the rivals pass the rows without a stop', () => {
  const race = createPhoneRace(data, { seed: 2, parked: rows });
  race.start();
  let slow = 0, seen = 0;
  for (let i = 0; i < HZ * 200 && race.phase !== 'done'; i++) {
    race.step(race.autopilot());
    for (const it of race.rivals) { const { s } = it.d.progress; if (s > 2890 && s < 3850) { seen++; if (it.d.car.speed < 10) slow++; } }
  }
  assert.equal(race.phase, 'done');
  assert.ok(seen > 3000 && slow < seen * .01, `${slow} of ${seen}`);
});
