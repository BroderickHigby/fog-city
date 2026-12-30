// A streamed tile with no buildings (a park: Lincoln Park) has a free kerb (street-life ready/plannedOver).
// Before, plannedOver() stayed false there, every fare stop near the cab failed fare-kerb.mjs kerbFree, and E booked
// no fare at the Lincoln Park start (playthrough bots, starts-3-of-6, Dec 14).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { phase } from '../air-perf/ready.js';
import { createStreetLife } from './index.js';

const named = (id) => { const g = new THREE.Group(); g.name = 'tile:' + id; return g; };

test('a tile streamed in with no buildings counts as planned, until it is unloaded', () => {
  const life = createStreetLife(new THREE.Group(), { roads: { nodes: [], edges: [] }, streetJson: () => ({}) });
  const box = [-9100, 1050, -9050, 1100]; // (inside t-19_2)
  assert.equal(life.plannedOver(box), false, 'not streamed yet');
  const park = named('t-19_2');
  life.ready(park);
  assert.equal(life.plannedOver(box), true);
  assert.deepEqual(life.standingCars(box), [], 'and no kerb car stands there');
  // (a box that reaches into a tile next to it that has not streamed in is still not planned)
  assert.equal(life.plannedOver([-9100, 990, -9050, 1010]), false);
  life.unload(park);
  assert.equal(life.plannedOver(box), false, 'unloaded');
});

test('a tile with buildings is planned by its plan, not by ready()', () => {
  const life = createStreetLife(new THREE.Group(), { roads: { nodes: [], edges: [] }, streetJson: () => ({}) });
  const geometry = new THREE.BufferGeometry();
  geometry.userData.fcBuildings = [];
  const group = named('t0_-1');
  life.prepare('t0_-1', geometry, null, group, new Map());
  life.ready(group);
  assert.equal(life.plannedOver([0, -400, 10, -300]), false, 'its plan has not run yet');
});

test('behind the start menu a frame that draws a picture plans no tile: the next one does (air-perf/ready.js)', async (t) => {
  const life = createStreetLife(new THREE.Group(), { roads: { nodes: [], edges: [] }, streetJson: () => ({}) });
  t.after(() => { delete phase.draws; });
  await life.loaded;
  const geometry = new THREE.BufferGeometry(), camera = { position: new THREE.Vector3(250, 10, -250) }, box = [200, -400, 210, -300]; // (well inside the tile)
  geometry.userData.fcBuildings = [];
  life.prepare('t0_-1', geometry, null, named('t0_-1'), new Map());
  phase.draws = true; life.update(camera);
  assert.equal(life.plannedOver(box), false);
  phase.draws = false; life.update(camera);
  assert.equal(life.plannedOver(box), true);
});
