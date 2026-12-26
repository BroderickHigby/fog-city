// node --test waterfront/flow/street.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STREET, createStreetIndex } from './street.mjs';
import { prepareWorld } from '../world.mjs';

const ROADS = Object.freeze({
  edges: [
    // an east-west street 12 m wide, and a north-south one 8 m wide crossing it at (0, 0)
    { kind: 'arterial', widthM: 12, points: [[-200, 0], [0, 0], [200, 0]] },
    { kind: 'residential', widthM: 8, points: [[0, -150], [0, 150]] },
    // a walk-only path, and a city stairway (roads.json marks it pedestrian): never street
    { kind: 'path', widthM: 4, points: [[100, 50], [100, 120]] },
    { kind: 'other', pedestrian: true, widthM: 6.5, points: [[-150, -60], [-150, -120]] },
    // a street with no width in the data
    { kind: 'other', points: [[-100, 80], [-40, 80]] },
  ],
});

test('on the roadway and its slack it is street; the sidewalk beyond, a path and the open ground are not', () => {
  const index = createStreetIndex(ROADS);
  assert.equal(index.on(150, 300), true);          // (not built yet: the benefit of the doubt)
  while (!index.add(1)) { /* one edge at a time */ }
  assert.equal(index.info().done, true);
  assert.equal(index.on(150, 0), true);
  assert.equal(index.on(150, 6 + STREET.slack - 0.1), true);
  assert.equal(index.on(150, 6 + STREET.slack + 0.3), false);
  assert.equal(index.on(0, 120), true);
  assert.equal(index.on(4 + STREET.slack + 0.3, 120), false);
  assert.equal(index.on(100, 80), false);           // the path
  assert.equal(index.on(-150, -90), false);         // the stairway
  assert.equal(index.on(-70, 80 + STREET.width / 2 + STREET.slack - 0.2), true);
  assert.equal(index.on(500, 500), false);
});

test('built in slices: the same answers whatever the slice size', () => {
  const a = createStreetIndex(ROADS), b = createStreetIndex(ROADS);
  a.add(1000);
  while (!b.done) b.add(1);
  for (const [x, z] of [[150, 0], [150, 9], [0, 120], [7, 120], [-70, 86], [100, 80]]) assert.equal(a.on(x, z), b.on(x, z), x + ',' + z);
  assert.equal(createStreetIndex({ edges: [] }).done, true);
  assert.equal(createStreetIndex(null).on(1, 2), true);
});

test('the real city: the Marina loop is street, Marina Green, the Ferry Building plaza and a park lawn are not', () => {
  const tile = (name) => fs.readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
  const { roads } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
  const index = createStreetIndex(roads);
  while (!index.add(2000)) { /* */ }
  // Marina Blvd by Marina Green, in its lanes, and Chestnut St at Fillmore
  for (const [x, z] of [[-3853.75, -1212.76], [-4142.55, -1173.48], [-4037.75, -540.84], [-3799.31, -901.76]]) assert.equal(index.on(x, z), true, x + ',' + z);
  for (const [name, x, z] of [['Marina Green lawn', -3941, -1290], ['Ferry Building plaza', 30, 10], ['Golden Gate Park lawn', -6500, 2300], ['the Pemberton Pl stairway', -4686, 4127.4]]) assert.equal(index.on(x, z), false, name);
  // Where the car was in the real game (session 2, off Divisadero St): 0.4 m inside the kerb, and up on the sidewalk
  // 1.3 m past it (a person walked into it there) and 1.8 m past it.
  assert.equal(index.on(-4374.03, -745.98), true);
  assert.equal(index.on(-4376.42, -750.16), false);
  assert.equal(index.on(-4370.81, -712.02), false);
});
