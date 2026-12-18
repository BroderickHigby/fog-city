import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CARS_M, FAR_FROM_M, FAR_TO_M, parkedPlacements, standInCar } from './parked.mjs';

function modelExtras() {
  const bytes = readFileSync(new URL('../../public/models/pier39-garage.glb', import.meta.url));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  return json.nodes.find((n) => n.name === 'pier39_garage').extras;
}

test('the stand-in car is light, closed and stands on the ground', () => {
  const car = standInCar();
  const tris = car.positions.length / 9;
  assert.ok(tris > 60 && tris <= 170, `${tris} triangles`);
  assert.equal(car.normals.length, car.positions.length);
  assert.equal(car.grey.length, car.positions.length);
  let minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < car.positions.length; i += 3) {
    minY = Math.min(minY, car.positions[i + 1]); maxY = Math.max(maxY, car.positions[i + 1]);
    minZ = Math.min(minZ, car.positions[i + 2]); maxZ = Math.max(maxZ, car.positions[i + 2]);
  }
  assert.equal(minY, 0);
  assert.ok(maxY > 1.3 && maxY < 1.6);
  assert.ok(maxZ - minZ > 4.3 && maxZ - minZ < 4.8);
  for (let i = 0; i < car.normals.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(car.normals[i], car.normals[i + 1], car.normals[i + 2]) - 1) < 1e-4);
  }
});

test('parked placements read the model extras and keep bad rows out', () => {
  const extras = { carStride: 7, carColors: ['#ffffff', '#000000'], levels: [0.25, 3.45, 6.88, 9.7, 12.55, 15.4],
    parkedCars: [1, 0.25, 2, 0, 1, 1.02, 0.6, 3, 15.4, 4, Math.PI, 0, 0.9, 1, 'x', 0, 0, 0, 0, 1, 1, 5, 3.45, 6, 0, 9, -1, 2] };
  const cars = parkedPlacements(extras);
  assert.equal(cars.length, 3);
  assert.deepEqual(cars.map((c) => c.roof), [false, true, false]);
  assert.equal(cars[0].color, '#000000');
  assert.equal(cars[1].color, '#ffffff');
  assert.equal(cars[2].color, '#ffffff');
  assert.equal(cars[2].scale, 1);
  assert.equal(cars[2].shade, 1);
  assert.deepEqual(parkedPlacements(null), []);
});

test('the committed model carries a few hundred parked cars on six levels', () => {
  const cars = parkedPlacements(modelExtras());
  assert.ok(cars.length > 250 && cars.length < 700, `${cars.length} cars`);
  assert.equal(new Set(cars.map((c) => c.y)).size, 6);
  assert.ok(cars.filter((c) => c.roof).length > 20);
  assert.ok(FAR_TO_M < FAR_FROM_M && CARS_M < FAR_TO_M);
});
