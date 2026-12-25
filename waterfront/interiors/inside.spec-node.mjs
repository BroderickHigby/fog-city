import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { conservatory } from '../conservatory/house.mjs';
import { createInside } from './inside.js';

function city() {
  const scene = new THREE.Scene(), layer = new THREE.Group(), model = new THREE.Group(), leaf = new THREE.Group(), stand = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ name: 'Palm trunk' }));
  layer.name = 'landmarks'; model.name = conservatory.landmark; leaf.name = 'leaf';
  model.position.set(conservatory.at.x, 75, conservatory.at.z); model.add(leaf, stand); layer.add(model); scene.add(layer);
  let loads = 0; const eyes = [];
  const look = { open: () => [{ door: 0, node: leaf, turn: -1 }], build: () => ({ group: new THREE.Group(), update: (now) => eyes.push(now) }) };
  const house = createInside(scene, conservatory, look, { load: async () => { loads++; return new THREE.Group(); } });
  return { scene, house, leaf, stand, eyes, loads: () => loads, at: (out) => house.update({ x: conservatory.at.x + conservatory.reach + out, y: 76, z: conservatory.at.z }) };
}

test('the inside is fetched once, only near the house, and drawn only near it', async () => {
  const c = city();
  c.at(2000); c.at(200); await null;
  assert.equal(c.loads(), 0, 'nothing on the other side of the park');
  c.at(100); c.at(90); await new Promise((r) => setTimeout(r));
  assert.equal(c.loads(), 1);
  assert.ok(c.house.ready && !c.stand.visible, 'the stand-in plants are gone');
  const inside = c.scene.children.at(-1);
  assert.equal(inside.position.x, conservatory.at.x);
  c.at(100); assert.equal(inside.visible, false); assert.equal(c.eyes.length, 0);
  c.at(10); assert.equal(inside.visible, true); assert.equal(c.eyes.length, 1);
  c.at(3000); assert.equal(inside.visible, false, 'and away again');
  assert.equal(c.loads(), 1);
});

test('the drawn leaves turn with the doors that stop the walker', () => {
  const c = city(); c.at(50);
  const [x, z] = conservatory.outside(conservatory.doors[0], 1);
  for (let i = 0; i < 120; i++) c.house.doors.step(1 / 60, [{ x, z }]);
  assert.ok(c.leaf.rotation.y < -1.3);
});
