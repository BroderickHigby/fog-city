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
  let street;
  try { street = createRoadside(scene, route, world, makeCurbs(route, roads, world), roads); } finally { delete globalThis.document; }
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

  // lamp-glare: one glare draw for every style, with a slot for each of the pendants' two globes
  const glare = scene.getObjectByName('waterfront-lamp-glare'), pendants = scene.getObjectByName('Ferry Building twin pendants');
  assert.equal(scene.children.filter((o) => o.isPoints).length, 1);
  const { start, count } = street.glare.ranges.ferry;
  assert.equal(count, 2 * pendants.count);
  assert.ok(pendants.count > 0);
  street.setWeather('dusk');
  assert.ok(glare.visible);
  assert.equal(scene.getObjectByName('Embarcadero glass').material.emissiveIntensity, 2.4);
  const m = new T.Matrix4(), pos = glare.geometry.getAttribute('position');
  for (let i = 0; i < pendants.count; i++) {
    pendants.getMatrixAt(i, m);
    const foot = new T.Vector3().setFromMatrixPosition(m);
    for (let j = 0; j < 2; j++) {
      const k = start + 2 * i + j;
      assert.ok(Math.abs(Math.hypot(pos.getX(k) - foot.x, pos.getZ(k) - foot.z) - 1.18) < 0.01, 'a globe either side');
      assert.ok(Math.abs(pos.getY(k) - foot.y - 6.22) < 0.01, 'at the glass');
    }
  }
  // by day the lamps are dark and their glare, emitters and pools draw nothing
  street.setWeather('clear');
  assert.equal(glare.visible, false);
  assert.equal(scene.getObjectByName('Embarcadero glass').material.emissiveIntensity, 0);
  const pools = scene.children.filter((o) => o.isInstancedMesh && o.geometry.type === 'PlaneGeometry');
  assert.ok(pools.length >= 3 && pools.every((o) => o.material.visible === false));
  assert.equal(scene.getObjectByName('waterfront-mast-emitters').material.visible, false);
  street.setWeather('fog');
  assert.ok(glare.visible && pools.every((o) => o.material.visible && Math.abs(o.material.opacity - 0.23) < 1e-9));
});
