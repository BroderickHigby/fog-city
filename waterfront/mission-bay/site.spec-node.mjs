// The blocks built since the 2010 survey (site.mjs): the owner's ride of Dec 28 2026, "I'm on
// Warriors Way ... We should be able to see Chase Center", and "there's a lot more buildings now
// in Mission Bay, China Basin".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { prepareWorld, correctRoads } from '../world.mjs';
import { CHASE_CENTER_ID, GONE_EDGES, missionBayBuildings } from './site.mjs';
import { createMissionBay } from './view.js';

const file = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const sourceRoads = JSON.parse(file('roads.json'));
const { world, roads } = prepareWorld(file('world.colliders.bin'), sourceRoads, JSON.parse(file('boundary.json')));
const all = world.tiles.flatMap(t => t.buildings);
const record = id => all.find(b => b.id === id);

test('Chase Center stands on its block off Warriors Way, 38 m tall, with Uber\'s headquarters beside it', () => {
  const chase = record(CHASE_CENTER_ID);
  assert.ok(chase, 'Chase Center is a collider');
  assert.ok(Math.abs(chase.topY - chase.baseY - 38.1) < .01);
  assert.ok(chase.baseY > 1 && chase.baseY < 6, 'on the ground: ' + chase.baseY);
  // The arena's middle, south of Warriors Way and north of 16th St, between 3rd St and Terry A Francois Blvd.
  assert.ok(pointInPolygon(555, 3065, chase.footprint));
  assert.ok(surfaceHeight(world, 555, 3065, 100) > chase.baseY + 37);
  for (const name of ['Uber Headquarters Building 1', 'Uber Headquarters Building 3', 'Visa', 'The Canyon', 'Verde', 'One Mission Bay']) {
    const b = missionBayBuildings.find(m => m.name === name);
    assert.ok(b && record(b.id), name);
  }
});

test('every new block stands clear of the streets a car may drive and of the survey\'s buildings', () => {
  const ours = new Set(missionBayBuildings.map(b => b.id));
  const old = all.filter(b => !ours.has(b.id) && !b.id.startsWith('fourth-street'));
  for (const b of missionBayBuildings) {
    for (const e of roads.edges) {
      if (e.kind === 'freeway' || e.kind === 'ramp' || e.gradeSeparated || e.pedestrian) continue;
      for (const [x, z] of e.points) assert.equal(pointInPolygon(x, z, b.footprint), false, `${e.id} ${e.name} runs into ${b.name ?? b.id}`);
    }
    const [cx, cz] = b.footprint.reduce(([sx, sz], [x, z]) => [sx + x / b.footprint.length, sz + z / b.footprint.length], [0, 0]);
    if (pointInPolygon(cx, cz, b.footprint)) assert.equal(old.some(o => pointInPolygon(cx, cz, o.footprint)), false, `${b.name ?? b.id} inside a survey building`);
  }
});

test('the 2010 drives through the arena and the Uber blocks are gone from the road graph, nothing else', () => {
  for (const id of GONE_EDGES) {
    assert.ok(sourceRoads.edges.some(e => e.id === id), id + ' is in the source data');
    assert.equal(roads.edges.some(e => e.id === id), false, id + ' is removed');
  }
  assert.equal(correctRoads(sourceRoads).edges.length, roads.edges.length);
});

test('the view draws the new blocks with the city\'s wall shader and Chase Center in its white bands', () => {
  const scene = new THREE.Scene(), material = new THREE.MeshStandardMaterial({ name: 'fc:building' });
  const view = createMissionBay(scene, { world, material });
  assert.equal(view.update({ x: -2000, z: 0 }), false, 'nothing built far away');
  assert.equal(view.update({ x: 450, z: 2960 }), true);
  const walls = scene.getObjectByName('Mission Bay · new buildings');
  assert.equal(walls.material, material);
  assert.ok(walls.geometry.getAttribute('_facade'), 'the window shader\'s facade codes');
  assert.ok(walls.geometry.userData.fcBuildings.length >= missionBayBuildings.length - 1);
  const skin = scene.getObjectByName('Chase Center · white aluminium bands'), chase = record(CHASE_CENTER_ID);
  skin.geometry.computeBoundingBox();
  assert.ok(skin.geometry.boundingBox.max.y > chase.topY - .5 && skin.geometry.boundingBox.min.y < chase.baseY + 8);
  assert.ok(scene.getObjectByName('Chase Center · glazing'));
});
