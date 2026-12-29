// Today's shift keeps out of the streets where a car that keeps to its lane meets a house, and nobody waits there for a rider in vain (house-in-lane.mjs, issue 681).
// LC_ALL=C node --test waterfront/house-in-lane.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { housesInLanes, wallInLane, wallOnWay, LANE } from './house-in-lane.mjs';
import { cityStarts, createCityDispatch, isDispatchStreet, isSurfaceStreet } from './city-dispatch.mjs';
import { prepareWorld } from './world.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const list = JSON.parse(fs.readFileSync(new URL('./house-in-lane.json', import.meta.url), 'utf8'));
const by = new Map(roads.edges.map((e) => [e.id, e]));

test('the list is the one that the streets and the buildings of today give', () => {
  assert.deepEqual(list, housesInLanes(roads, world), 'node waterfront/house-in-lane.mjs --write renews it');
  assert.ok(list.length > 300 && list.length < 600, list.length + ' streets');
});

test('no street of a shift has a house in its lane, and no start of the menu stands in one that has', () => {
  assert.equal(isDispatchStreet(by.get('c12754000')), false, 'Turk Murphy Lane: its line runs through a house');
  assert.ok(roads.edges.filter(isDispatchStreet).length > 14000);
  for (const e of roads.edges) if (isSurfaceStreet(e) && !isDispatchStreet(e)) assert.ok(Math.max(wallInLane(e, world), wallInLane(e, world, true)) >= LANE.cornerM, e.id + ' ' + e.name);
  for (const [id, [name, edge]] of Object.entries(cityStarts)) assert.ok(isDispatchStreet(by.get(edge)), id + ' ' + name);
});

const dispatch = createCityDispatch(roads, world, null, null);
/** A car in the middle of the street `e`, along its line or against it, that asks for a rider. */
const carIn = (e, back = false) => {
  const j = (e.points.length - 1) >> 1, [a, b] = back ? [e.points[j + 1], e.points[j]] : [e.points[j], e.points[j + 1]];
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, heading: Math.atan2(b[0] - a[0], a[1] - b[1]), speed: 0 };
};
const ride = (car) => dispatch.booking(car, 2, () => true, null, true, [], 1);

test('whoever stands in such a street gets a rider, and no ride meets a house on its way', () => {
  let places = 0, rides = 0;
  for (const id of list) {
    const car = carIn(by.get(id)), trip = ride(car);
    places++; if (!trip) continue;
    rides++;
    assert.ok(wallOnWay(trip.route, world, trip.route.nearest(car.x, car.z).s, trip.fare.drop.s) < LANE.cornerM, `the ride from ${id} meets a house`);
  }
  assert.ok(rides >= places * .8, `a rider in ${rides} of ${places} (without the street beside it: 233)`);
});

test('the dead ends beside such a street keep their riders: some of these streets have the house on one side only', () => {
  for (const id of ['c10353000', 'c14227000', 'c14233000', 'c14295000', 'c14315000', 'c14336000', 'c14337000', 'c19774000', 'c13018002', 'c7516000', 'c14226000', 'c5044000'])
    assert.ok(ride(carIn(by.get(id))) || ride(carIn(by.get(id), true)), id + ' ' + by.get(id).name);
});
