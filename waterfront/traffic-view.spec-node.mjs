import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { streetVehicles } from './street-vehicles.mjs';
import { createTrafficView, TRAFFIC_SHADE_M } from './traffic-view.js';

// Every family file is a small car: paint, glass and a tyre (the shared family materials are made per file).
function family() {
  const scene = new T.Group();
  const glass = new T.MeshStandardMaterial({ name: 'fleet_glass', transparent: true, opacity: .66, depthWrite: false });
  scene.add(new T.Mesh(new T.BoxGeometry(2, 1, 4), new T.MeshStandardMaterial({ name: 'paint' })));
  scene.add(new T.Mesh(new T.BoxGeometry(1.6, .5, 2), glass));
  scene.add(new T.Mesh(new T.BoxGeometry(.3, .6, .6), new T.MeshStandardMaterial({ name: 'rubber' })));
  return { scene };
}

test('moving cars get the pane glass and a contact shade in the shared draw, near the viewer only', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => family());
  const at = (x) => ({ x, y: 0, z: 0, heading: 0, speed: 0, steer: 0 });
  const vehicles = [0, 30, 60, TRAFFIC_SHADE_M + 20, 200].map((x, i) => ({ model: streetVehicles[i % 2], state: at(x), braking: false }));
  const scene = new T.Scene();
  const view = await createTrafficView(scene, { vehicles });
  await new Promise((resolve) => setImmediate(resolve)); // the tier swap
  const glass = view.group.getObjectsByProperty('isMesh', true).filter((o) => o.material.name === 'fleet_glass');
  assert.ok(glass.length >= vehicles.length);
  for (const o of glass) {
    assert.ok(o.material.userData.fcPaneMirror > 1, 'a pane');
    assert.equal(o.userData.passCullSafe, true);
  }
  assert.ok(new Set(glass.map((o) => o.material)).size < glass.length, 'cars of one family share one pane');
  view.update({ x: 0, z: 0 }, 0);
  const shade = scene.getObjectByName('parked:contact');
  assert.equal(shade.count, 3, 'the three cars within ' + TRAFFIC_SHADE_M + ' m');
  assert.equal(scene.children.filter((o) => o.name === 'parked:contact').length, 1);
  const m = new T.Matrix4();
  shade.getMatrixAt(1, m);
  assert.ok(Math.abs(m.elements[12] - 30) < 1e-6, 'under the car');
  view.update({ x: 1000, z: 0 }, 0);
  assert.equal(shade.count, 0);
  assert.equal(shade.visible, false);
});
