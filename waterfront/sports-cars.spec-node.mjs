import test from 'node:test';
import assert from 'node:assert/strict';
import { electricVehicles, streetVariant, streetVehicles, sportsVehicles } from './street-vehicles.mjs';
import { bodyDistance, parkedModel, parkedTint, placeShowCars, rideRecord, sportsNear } from './sports-cars.mjs';

const car = (x, z, heading, model = streetVehicles[1], extra = {}) =>
  ({ id: 'c' + x + ':' + z, model, mass: model.mass, seed: 7, state: { x, z, heading, y: 0 }, ...extra });

test('two sports families with bodies, tints and their own list', () => {
  assert.deepEqual(sportsVehicles.map(v => v.id), ['riptide-spider', 'longshore-roadster']);
  assert.equal(streetVehicles.some(v => v.sports), false, 'traffic and the other parked sets keep their picks');
  for (const v of sportsVehicles) {
    assert.equal(v.sports, true);
    assert.ok(v.tints.length >= 6 && v.mass > 1000 && v.dimensions.halfWidth > 0.95);
    assert.equal(v.url, 'models/waterfront-fleet/' + v.id + '.glb');
  }
});

test('about one parked car in 25 is a sports car; the others keep their model, but for three vans in four', () => {
  let sports = 0, kept = 0, vans = 0, swapped = 0;
  const van = (m) => /-van/.test(m.id);
  const n = 20000;
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    const model = parkedModel(h, streetVehicles, sportsVehicles);
    if (model.sports) sports++;
    else if (model === streetVehicles[(h >>> 5) % streetVehicles.length]) { kept++; vans += van(model); }
    else if (van(streetVehicles[(h >>> 5) % streetVehicles.length]) && !van(model)) swapped++;
  }
  assert.ok(Math.abs(sports / n - 1 / 25) < 0.006, String(sports / n));
  assert.equal(kept + sports + swapped, n);
  assert.ok(Math.abs(vans / (vans + swapped) - 1 / 4) < .03, 'one van in four stays: ' + vans / (vans + swapped));
  assert.ok(vans / n < 1 / 12, 'at most one van in 12 places: ' + vans / n);
});

test('show cars take the nearest slots ahead of each start, one of each family', () => {
  const cars = [car(0, -30, 0), car(0, -60, 0), car(0, 40, 0), car(500, 0, 0), car(510, -20, 0), car(505, 30, 0)];
  const placed = placeShowCars(cars, [{ x: 0, z: 0, heading: 0 }, { x: 500, z: 10, heading: 0 }], sportsVehicles);
  assert.deepEqual(placed.map(v => [v.state.x, v.state.z, v.model.id, v.tint]), [
    [0, -30, 'riptide-spider', 0], [0, -60, 'longshore-roadster', 0],
    [500, 0, 'riptide-spider', 1], [510, -20, 'longshore-roadster', 1],
  ]);
  assert.equal(parkedTint(placed[0], ['#000']), '#8fd400');
  assert.equal(parkedTint(cars[2], ['#111', '#222']), '#111');
});

test('a walker within 2.5 m of a free sports car body can take it', () => {
  const sports = car(0, 0, Math.PI / 2, sportsVehicles[0]);
  const cars = [car(0, 8, 0), sports];
  assert.equal(bodyDistance(sports, 0, 0), 0);
  // Heading east: the body runs along x. Standing 3.4 m north of the centre is 2.43 m from the side.
  assert.ok(Math.abs(bodyDistance(sports, 0, -3.4) - (3.4 - 0.974)) < 1e-9);
  assert.equal(sportsNear(cars, { x: 0, z: -3.4 }), sports);
  assert.equal(sportsNear(cars, { x: 0, z: -3.6 }), null);
  assert.equal(sportsNear(cars, { x: 0, z: -3.4 }, 2.5, () => false), null);
  sports.taken = true;
  assert.equal(sportsNear(cars, { x: 0, z: -1.5 }), null);
  const record = rideRecord(sportsVehicles[1], { x: 1, z: 2, heading: 0, y: 0 });
  assert.equal(record.taken, true);
  assert.equal(record.home, record.state);
});

test('EVs replace only matching sedan and SUV slots without displacing selected cars', () => {
  const ids = { sedan: 'bay-fastback', 'utility-suv': 'bay-crossover' };
  for (const base of [...streetVehicles, ...sportsVehicles]) {
    const variant = streetVariant(base, 0);
    assert.equal(variant.id, ids[base.id] ?? base.id);
    assert.equal(variant.dimensions, base.dimensions);
    assert.equal(variant.mass, base.mass);
    assert.equal(streetVariant(base, 1), base);
    assert.equal(streetVariant(base, 2), base);
  }
  for (const model of electricVehicles) {
    const selected = rideRecord(model, { x: 0, z: -8, heading: 0 });
    const placed = placeShowCars([selected, car(0, -30, 0), car(0, -45, 0)], [{ x: 0, z: 0, heading: 0 }], sportsVehicles);
    assert.equal(selected.model, model);
    assert.equal(placed.length, 2);
  }
});
