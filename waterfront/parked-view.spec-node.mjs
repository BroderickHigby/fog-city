// node --test waterfront/parked-view.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { streetVehicles } from './street-vehicles.mjs';
import { createParkedView, PARKED_DRAW_M, PARKED_REFRESH_M } from './parked-view.js';
import { popFadeUniforms } from './pop-in-fade/index.js';
import { inKeepBox } from './pop-in-fade/fade.mjs';

// Every family file is a small car: its paint and a tyre (the family materials are made per file).
function family() {
  const scene = new T.Group();
  scene.add(new T.Mesh(new T.BoxGeometry(2, 1, 4), new T.MeshStandardMaterial({ name: 'paint' })));
  scene.add(new T.Mesh(new T.BoxGeometry(.3, .6, .6), new T.MeshStandardMaterial({ name: 'rubber' })));
  return { scene };
}

test('parked cars dissolve in before their cut: the far paint follows the viewer every frame; the far lots keep their cut', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => family());
  const car = (x, z, extra = {}) => ({ id: 'p' + x, model: streetVehicles[0], state: { x, y: 0, z, heading: 0, speed: 0, steer: 0 }, seed: x, awake: false, ...extra });
  const lot = [car(300, 50, { drawRange: 330 }), car(320, 60, { drawRange: 330 })];
  const cars = [car(10, 0), car(100, 0), car(150, 0), car(PARKED_DRAW_M + 10, 0), ...lot];
  const scene = new T.Group(); // (no pass-cull registry: the counts are written at once)
  const render = await createParkedView(scene, { cars });
  await new Promise((resolve) => setTimeout(resolve, 20)); // the tier sets
  render({ x: 0, z: 0 }, true);
  const paints = scene.children.filter((o) => o.isInstancedMesh && o.material.name === 'paint');
  const faded = paints.filter((m) => popFadeUniforms(m.material));
  assert.equal(faded.length, 1, 'the far file\'s paint only');
  const far = faded[0], u = popFadeUniforms(far.material);
  assert.equal(far.count, 4, 'the cars at 100 and 150 m and in the far lot (tier 2); the cut itself is where it was');
  assert.deepEqual(u.bands.value[0].toArray(), [0, 0, PARKED_DRAW_M - PARKED_REFRESH_M - 41, PARKED_DRAW_M - PARKED_REFRESH_M - 1]);
  const boxes = u.keep.value.map((v) => v.toArray());
  for (const v of lot) assert.ok(inKeepBox(boxes, v.state.x, v.state.z), 'the lot drawn to 330 m keeps its cut');
  for (const v of cars.slice(0, 4)) assert.equal(inKeepBox(boxes, v.state.x, v.state.z), false);
  // Between refreshes the shader's eye still moves with the viewer.
  render({ x: 3, z: 1 });
  assert.deepEqual(u.eye.value.toArray(), [3, 0, 1]);
  for (const m of paints.filter((m) => m !== far)) assert.equal(popFadeUniforms(m.material), null);
});
