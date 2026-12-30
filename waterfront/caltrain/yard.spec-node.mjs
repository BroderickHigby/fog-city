import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { prepareWorld } from '../world.mjs';
import { caltrainTracks, caltrainPlatforms, caltrainBuffers } from './yard.mjs';
import { buildCaltrainYard, createCaltrainYard } from './view.js';
import { meshGroundHeight, pointInPolygon } from '../../src/sim/world.ts';

const file = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const roadsJson = JSON.parse(file('roads.json'));
let prepared;
const world = () => prepared ??= prepareWorld(file('world.colliders.bin'), roadsJson, JSON.parse(file('boundary.json')));
const length = points => points.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);

test('4th and King has its station tracks, ending at buffer stops by 4th St', () => {
  assert.ok(caltrainTracks.length >= 40, `${caltrainTracks.length} tracks`);
  assert.ok(caltrainTracks.reduce((s, t) => s + length(t.points), 0) > 8000);
  assert.equal(caltrainPlatforms.length, 6);
  assert.ok(caltrainBuffers.length >= 12);
  // The buffer stops sit between Townsend and King, just west of 4th St (4th and King is about (-30, 2127)).
  const station = caltrainBuffers.filter(([x, z]) => Math.hypot(x + 105, z - 2120) < 80);
  assert.ok(station.length >= 12, `${station.length} buffer stops at the head house`);
});

test('the platforms are low colliders the cab and feet meet, the tracks are open ground', () => {
  const { world: w } = world();
  const buildings = w.tiles.flatMap(t => t.buildings);
  for (const p of caltrainPlatforms) {
    const record = buildings.find(b => b.id === 'caltrain-platform-' + p.ref);
    assert.ok(record, 'platform ' + p.ref);
    assert.ok(record.topY - record.baseY < 1.5 && record.topY - record.baseY > .8);
  }
  // No survey building stands on a track.
  const near = buildings.filter(b => !b.id.startsWith('caltrain') && b.footprint.some(([x, z]) => x > -760 && x < 20 && z > 2000 && z < 2900));
  for (const t of caltrainTracks) for (const [x, z] of t.points) {
    assert.ok(!near.some(b => pointInPolygon(x, z, b.footprint)), `track point ${x}, ${z} inside a building`);
    assert.ok(meshGroundHeight(w, x, z) > 0.5, `track point ${x}, ${z} on dry ground`);
  }
});

test('the yard is drawn: ballast with sleepers, rails and platforms', () => {
  const scene = new THREE.Scene();
  const lazy = createCaltrainYard(scene, { ground: () => 3, roads: roadsJson });
  assert.equal(lazy.update({ x: -150, z: 2200 }), false, 'waits for the drawn tile under the station');
  const { ballast, rails, platforms } = buildCaltrainYard(scene, { ground: () => 3, roads: roadsJson });
  for (const mesh of [ballast, rails, platforms]) assert.ok(mesh.geometry.attributes.position.count > 1000, mesh.name);
  assert.ok(ballast.material.map, 'sleeper texture');
  assert.ok(scene.getObjectByName('Caltrain · 4th and King'));
});
