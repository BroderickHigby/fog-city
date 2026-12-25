import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { vehicleFamily } from '../family-models.js';
import { createPackView } from './pack-view.js';

test('a pack car first drawn with the only file at hand casts a shadow once that file is its middle body', async (t) => {
  const body = new T.Group();
  body.add(new T.Mesh(new T.BoxGeometry(2, 1.4, 4), new T.MeshStandardMaterial({ name: 'paint' })));
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: body }));
  const scene = new T.Scene(), pack = createPackView({ scene, vehicleSurface: null });
  const list = [{ key: 'race:ana', entry: { model: 'bay-fastback', paint: '#1f7a8c' }, pose: { x: 0, y: 0, z: 0, heading: 0 }, placed: true }];
  await vehicleFamily('bay-fastback');
  pack.frame(list, { x: 0, z: 20 });
  const mesh = () => scene.getObjectsByProperty('isInstancedMesh', true).find((m) => m.count > 0);
  assert.ok(mesh());
  pack.prepare(list);
  await new Promise((r) => setTimeout(r, 20));
  pack.frame(list, { x: 0, z: 20 });
  assert.equal(mesh().castShadow, true);
  pack.dispose();
});
