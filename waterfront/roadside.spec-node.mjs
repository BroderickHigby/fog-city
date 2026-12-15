import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from './world.mjs';
import { createRoadside } from './roadside.js';
import { makeCurbs } from './curbs.mjs';

const dir = new URL('../public/tiles/sf/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir));

test('roadside lamps: every lamp batch takes the sun\'s shadow; the Ferry pendants still cast', () => {
  const { world, roads, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
  const scene = new T.Scene();
  globalThis.document = { createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText() {} }) }) };
  try { createRoadside(scene, route, world, makeCurbs(route, roads, world), roads); } finally { delete globalThis.document; }
  const lit = ['waterfront-mast-frames', 'waterfront-mast-lenses', 'waterfront-lantern-frames', 'waterfront-lantern-lenses',
    'Ferry Building twin pendants', 'Embarcadero glass', 'Ferry Building granite bollards'];
  for (const name of lit) {
    const mesh = scene.getObjectByName(name);
    assert.ok(mesh?.isInstancedMesh && mesh.count > 0, name);
    assert.equal(mesh.receiveShadow, true, name + ' receives');
  }
  assert.equal(scene.getObjectByName('Ferry Building twin pendants').castShadow, true);
  // cobra and lantern shadows come from their models' shadow-only batch (street-lamp-models.js), not the drawn batch
  assert.equal(scene.getObjectByName('waterfront-mast-frames').castShadow, false);
});
