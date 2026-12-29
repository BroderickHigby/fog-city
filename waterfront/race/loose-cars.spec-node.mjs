// Cars let loose from a race (loose-cars.mjs), and what the field does with them (field.mjs stepRivals).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoose, letGo, place, poseOf, carAt, looseItem, isOut } from './loose-cars.mjs';
import { createField, stepRivals, fieldOf } from './field.mjs';
import { loadRaceCity } from './field-table.mjs';
import { orderWindow } from './result-rows.mjs';
import { prizeFor } from './ladder.mjs';

test('a pose keeps the way and the speed of the car, both ways', () => {
  const car = { x: 3, y: 1, z: -8, heading: .7, speed: 21, lateral: -4, yawRate: 1 };
  const back = carAt(car, poseOf(car));
  for (const k of ['x', 'y', 'z', 'heading', 'speed', 'lateral']) assert.ok(Math.abs(back[k] - car[k]) < 1e-9, k);
});

test('a loose car is placed by the physics, not stepped, and the others still see it; settled, it is out or drives again', async () => {
  const city = await loadRaceCity(), course = city.courses.find((c) => c.id === 'south-beach'), route = course.route;
  const loose = createLoose(), list = createField(course, { seed: 3, entries: fieldOf(9), ground: city.ground }), key = list[2].key;
  assert.equal(letGo(loose, key, list[2].d.car, 'rocket'), true);
  assert.equal(letGo(loose, key, list[2].d.car), false, 'once');
  assert.equal(place(loose, key, { x: NaN, y: 0, z: 0, heading: 0 }), false);
  const at = { x: list[2].d.car.x + 2, y: 3, z: list[2].d.car.z, vx: 5, vz: 1, heading: 2 };
  assert.equal(place(loose, key, at), true);
  assert.equal(place(loose, 'race:nobody', at), false);
  const step = (cars) => stepRivals(cars.map((it) => looseItem(loose, it)), { route, world: city.world, dt: 1 / 60, racing: true, finish: course.finish, gates: course.gates, people: [], player: null,
    targetOffset: (s) => route.lane(s), ground: city.ground, tireHeight: () => 0, boostSpots: [] }).list;
  let cars = list;
  for (let i = 0; i < 60; i++) cars = step(cars);
  assert.equal(cars[2].loose, true);
  assert.deepEqual([cars[2].d.car.x, cars[2].d.car.y, cars[2].d.car.z], [at.x, at.y, at.z], 'where it was put, whoever touched it');
  assert.ok(cars[0].d.car.speed > 3, 'the others race on');
  place(loose, key, null);
  assert.equal(looseItem(loose, list[2]).out, true, 'a wreck off the road is in nobody\'s way');
  assert.equal(isOut(loose, key), false);
  loose.get(key).state = 'out';
  assert.equal(isOut(loose, key), true);
  assert.equal(looseItem(loose, list[1]), list[1], 'a car its driver has is left alone');
});

test('the list of a big field: the leaders and the cars round the player; a small one whole', () => {
  const rows = (n, me) => Array.from({ length: n }, (_, i) => ({ key: 'c' + i, player: i === me }));
  assert.deepEqual(orderWindow(rows(24, 11)).map((r) => r.place), [1, 2, 3, 10, 11, 12, 13, 14]);
  assert.deepEqual(orderWindow(rows(24, 1)).map((r) => r.place), [1, 2, 3, 4]);
  assert.equal(orderWindow(rows(8, 3)).length, 8);
});

test('a ladder race of 24: first to third as ever, then a loss that grows with the place', () => {
  for (const p of [1, 2, 3]) assert.equal(prizeFor(p, 4, 24), prizeFor(p, 4));
  const lost = Array.from({ length: 21 }, (_, i) => prizeFor(i + 4, 4, 24));
  assert.ok(lost.every((c, i) => c < 0 && (i === 0 || c <= lost[i - 1])));
  assert.equal(lost[0], prizeFor(4, 4)); assert.equal(lost.at(-1), prizeFor(8, 4));
  assert.equal(prizeFor(6, 4, 24), prizeFor(4, 4), 'sixth of 24 is no worse than fourth of eight');
});

test('a car a rocket flipped does not come back where it was hit (issue 712)', async () => {
  const { rejoinAt, REJOIN } = await import('./loose-cars.mjs');
  // (shot 30 m ahead of the player: it comes back behind him, out of sight)
  assert.equal(rejoinAt(530, 500, 'rocket'), 500 - REJOIN.clear);
  // (flipped far from the player by a rival: back along the course, never on the spot)
  assert.equal(rejoinAt(2000, 500, 'rocket'), 2000 - REJOIN.back);
  // (a crash keeps its place; nothing goes before the start)
  assert.equal(rejoinAt(530, 500, 'crash'), 530);
  assert.equal(rejoinAt(40, 30, 'rocket'), REJOIN.least);
});
