import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from '../data/read.mjs';
import { crossings, finder } from './road-shape.mjs';

const read = (name) => fs.readFileSync(new URL('../data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
const { rows } = json('../looks/parked.json'), near = finder(data.race), cross = crossings(data.race, data.curbs.segments, data.world.props), HALF = 7.25;

test('parked cars stand in the parking lanes of Bay Street and leave the race its lanes', () => {
  assert.ok(rows.flatMap((row) => row.cars).length > 60);
  for (const { side, from, to, cars } of rows) {
    assert.ok(from >= 2900 && to <= 3866 && cars.length > 2);
    for (const car of cars) {
      const at = near(car.x, car.z), out = Math.abs(at.lat);
      assert.equal(Math.sign(at.lat), side); assert.ok(at.s > from && at.s < to);
      assert.ok(HALF - (out - 1) <= 2.25 && out + .94 <= HALF, `${car.x}, ${car.z}: ${out}`);
    }
  }
});

test('no parked car within 20 m of a cross street, and none inside another', () => {
  for (const { from, to, cars } of rows) {
    for (const c of cross) assert.ok(to < c.from - 19.9 || from > c.to + 19.9, `${from} ${to}`);
    cars.slice(1).forEach((car, i) => assert.ok(Math.hypot(car.x - cars[i].x, car.z - cars[i].z) > 4.5));
  }
});
