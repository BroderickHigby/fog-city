import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from '../data/read.mjs';
import { crossings, finder } from './road-shape.mjs';

const read = (name) => fs.readFileSync(new URL('../data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
const { rows } = json('../looks/parked.json'), near = finder(data.race), cross = crossings(data.race, data.curbs.segments, data.world.props), piers = rows.filter((row) => row.to < 2000), bay = rows.filter((row) => row.from >= 2900);
/** Every car of a row stands on its side of the street, between the curb (`half` from the middle) and 2.25 m from it. */
function inTheLane({ side, from, to, cars }, half) {
  assert.ok(cars.length > 2);
  for (const car of cars) {
    const at = near(car.x, car.z), out = Math.abs(at.lat);
    assert.equal(Math.sign(at.lat), side); assert.ok(at.s > from && at.s < to);
    assert.ok(half - (out - 1) <= 2.25 && out + .94 <= half, `${car.x}, ${car.z}: ${out}`);
  }
}

test('parked cars stand in the parking lanes of Bay Street and leave the race its lanes', () => {
  assert.equal(bay.length + piers.length, rows.length); assert.ok(bay.flatMap((row) => row.cars).length > 60);
  for (const row of bay) { assert.ok(row.to <= 3866); inTheLane(row, 7.25); }
});

test('on The Embarcadero they stand on the water side, each in a painted bay, behind the Ferry Building and up to the narrow road', () => {
  assert.ok(piers.flatMap((row) => row.cars).length > 60);
  for (const row of piers) {
    assert.ok(row.side === 1 && row.from > 250 && row.to < 1830); inTheLane(row, 7.35);
    for (const car of row.cars) { const off = near(car.x, car.z).s % 6.4 - 3.2; assert.ok(Math.abs(off) < .9, `${off.toFixed(2)} m from the middle of its bay`); } // (a bay is 6.4 m, looks/road.js)
  }
});

test('no parked car within 20 m of a cross street, and none inside another', () => {
  for (const { from, to, cars } of rows) {
    for (const c of cross) assert.ok(to < c.from - 19.9 || from > c.to + 19.9, `${from} ${to}`);
    cars.slice(1).forEach((car, i) => assert.ok(Math.hypot(car.x - cars[i].x, car.z - cars[i].z) > 4.5));
  }
});
test('the cars of the parking lot at the last corner stand far from the race, and none inside another', () => {
  const lot = json('../looks/lot.json'); assert.ok(lot.length > 40 && lot.length < 90);
  for (const [i, a] of lot.entries()) {
    let best = Infinity, p; for (const it of data.race.points) { const d = Math.hypot(it[0] - a.x, it[1] - a.z); if (d < best) { best = d; p = it; } } assert.ok(best > Math.max(p[4], p[5]) + 3.4, `car ${i}`);
    for (const b of lot.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2.29, `car ${i}`);
  }
});
