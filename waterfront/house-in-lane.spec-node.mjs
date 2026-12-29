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
