import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { prepareWorld } from '../world.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { groundWater, heightOnField, pointInPolygon } from '../../src/sim/world.ts';
import { onWater } from '../../src/sim/boundary.ts';
import { SLIP_PLAZA, SLIP_WATER, inSlip, slipGrade } from './pier-fifteen-slip.mjs';
import { createPierFifteenSlip } from './pier-fifteen-slip.js';
import { northWaterfrontGrade } from '../landscape/north-grades.mjs';

// Owner, voice ride 2026-12-29: "The Exploratorium near Pier 15 needs to be fixed." Issue 727.
// Since 2013 open water fills the slip between Piers 15 and 17 that the 2010 survey has as a parking lot.
const file = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world } = prepareWorld(file('world.colliders.bin'), JSON.parse(file('roads.json')), JSON.parse(file('boundary.json')));
const field = (x, z) => world.tiles.find(t => t.tileId === `t${Math.floor(x / 500)}_${Math.floor(z / 500)}`).ground;

test('the slip between the piers is open water, in the colliders and the drawn grade alike', () => {
  for (const [x, z] of [[-400, -680], [-360, -700], [-300, -755]]) {
    assert.ok(inSlip(x, z), `(${x}, ${z}) in the slip`);
    assert.ok(heightOnField(field(x, z), x, z) < -1, `(${x}, ${z}) under the bay`);
    assert.ok(groundWater(world, x, z), `(${x}, ${z}) marked water`);
    assert.ok(onWater(world.walls.shore, x, z), `(${x}, ${z}) beyond the shore`);
    assert.equal(northWaterfrontGrade(x, z, 2.3), slipGrade(x, z, 2.3), 'the drawn ground takes the same grade');
  }
});

test('the piers, the plaza and the promenade stay dry land', () => {
  const shed = world.tiles.flatMap(t => t.buildings).find(b => b.id === '201006.0000005');
  for (const [n, x, z] of [['Pier 15', -330, -660], ['Pier 17', -400, -740], ['plaza', -446, -650], ['promenade', -480, -625]]) {
    assert.ok(!inSlip(x, z), n);
    assert.ok(!onWater(world.walls.shore, x, z), `${n} is land for the walls`);
    assert.ok(roadGround(world, x, z) > .5, `${n} ground above the bay (the sheds stand on about 1 m)`);
  }
  assert.ok(pointInPolygon(-446, -650, SLIP_PLAZA), 'the plaza point');
  assert.ok(shed, 'the shed still stands round the slip');
});

test('the quay rail and two footbridges are drawn at deck height', () => {
  const scene = new THREE.Scene();
  const { mesh, bridges, quayY } = createPierFifteenSlip(scene, { ground: () => 3 });
  assert.equal(bridges.length, 2);
  for (const b of bridges) assert.ok(b.y > 2.5 && b.y < 4, 'deck at the piers');
  assert.ok(quayY > 2.5);
  assert.ok(mesh.geometry.attributes.position.count > 1000);
});
