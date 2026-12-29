// No way goes through a street where a car that keeps to its lane meets a house (house-in-lane.mjs, issue 681).
// LC_ALL=C node --test waterfront/house-in-lane.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { housesInLanes, wallInLane, LANE } from './house-in-lane.mjs';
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

test('no street that a way may use has a house in its lane, and no start of the menu stands in one that has', () => {
  assert.equal(isDispatchStreet(by.get('c12754000')), false, 'Turk Murphy Lane: its line runs through a house');
  assert.ok(roads.edges.filter(isDispatchStreet).length > 14000);
  for (const e of roads.edges) if (isSurfaceStreet(e) && !isDispatchStreet(e)) assert.ok(wallInLane(e, world) >= LANE.cornerM, e.id + ' ' + e.name);
  for (const [id, [name, edge]] of Object.entries(cityStarts)) assert.ok(isDispatchStreet(by.get(edge)), id + ' ' + name);
});

test('whoever stands in such a street gets a rider, the car drives itself to one where the lane is free, and no way goes through one', () => {
  const dispatch = createCityDispatch(roads, world, null, null), out = new Set(list), home = by.get(cityStarts.mission[1]).points[0];
  let places = 0, rides = 0, ways = 0, ends = 0;
  for (let k = 0; k < list.length; k += 6) {
    const e = by.get(list[k]), j = (e.points.length - 1) >> 1, [ax, az] = e.points[j], [bx, bz] = e.points[j + 1];
    const car = { x: (ax + bx) / 2, z: (az + bz) / 2, heading: Math.atan2(bx - ax, az - bz), speed: 0 };
    const ride = dispatch.booking(car, 2, () => true, null, true, [], 1), way = dispatch.routeTo({ x: home[0], z: home[1], heading: 0, speed: 0 }, car);
    places++; if (ride) rides++; if (!way.error) ways++;
    for (const [route, last] of [[ride?.route, 0], [way.route, 1]]) route?.streets.forEach((s, i, all) => {
      if (!out.has(s.id)) return;
      assert.ok(i === 0 || (last && i === all.length - 1), `${e.name}: through ${s.id}`); ends += last;
    });
  }
  assert.ok(rides >= places * .8, `a rider in ${rides} of ${places} (before the list: 61 percent)`);
  assert.ok(ways >= places * .8, `a way to ${ways} of ${places}`); assert.ok(ends > 0, 'some end in the street itself'); // (not to the islands)
});
