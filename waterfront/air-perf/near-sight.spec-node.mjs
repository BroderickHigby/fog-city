// A thing's large file is fetched by somebody who is near it, not by a look over the whole city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera } from 'three';
import { NEAR_SIGHT_M, onNearSight } from './near-sight.mjs';

const at = { x: 400, y: 30, z: 1400 };
const eye = (x, y, z) => { const camera = new PerspectiveCamera(); camera.position.set(x, y, z); camera.updateMatrixWorld(); return camera; };
const draw = (mesh, camera) => mesh.onBeforeRender(null, null, camera, null, null, null);

test('from the top of Twin Peaks nothing is fetched, near by it is, and once', () => {
  let asked = 0;
  const a = new Object3D(), b = new Object3D();
  onNearSight([a, b], at, NEAR_SIGHT_M, () => asked++);
  const hill = eye(-4663, 285, 4571);
  for (let n = 0; n < 100; n++) { draw(a, hill); draw(b, hill); }
  assert.equal(asked, 0);
  draw(b, eye(at.x + NEAR_SIGHT_M - 5, at.y, at.z));
  assert.equal(asked, 1);
  draw(a, eye(at.x, at.y, at.z)); draw(b, eye(at.x, at.y, at.z));
  assert.equal(asked, 1);
});

test('the height counts too: straight above it, high in the air, is not near', () => {
  let asked = 0;
  const a = new Object3D();
  onNearSight([a], at, 900, () => asked++);
  draw(a, eye(at.x, at.y + 901, at.z));
  assert.equal(asked, 0);
  draw(a, eye(at.x, at.y + 899, at.z));
  assert.equal(asked, 1);
});

test('a draw hook that a mesh had before still runs, and is all that is left afterward', () => {
  const a = new Object3D(), plain = new Object3D(), seen = [];
  const own = function (renderer, scene, camera) { seen.push([this, camera]); };
  a.onBeforeRender = own;
  onNearSight([a, plain], at, 900, () => {});
  const far = eye(9000, 30, 1400), near = eye(400, 30, 1300);
  draw(a, far);
  assert.deepEqual(seen, [[a, far]]);
  draw(a, near);
  assert.equal(seen.length, 2);
  assert.equal(a.onBeforeRender, own);
  assert.equal(Object.hasOwn(plain, 'onBeforeRender'), false); // (air-perf/merge.js and src/render/pass-cull.ts take only meshes without a hook)
});
