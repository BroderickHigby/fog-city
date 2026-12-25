// A body that keeps its pose: no bone work in those frames, and the drawn body still goes where its anchor goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { heldSkeleton } from './held-skeleton.mjs';
import { BEHIND_M, behind, bodyReach, NEAR_FAR_M, NEAR_M } from './index.js';

function body() {
  const geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, 1.5, 0], 3));
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute([1, 0, 0, 0], 4)); geometry.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0], 4));
  const root = new T.Bone(), arm = new T.Bone(), mesh = new T.SkinnedMesh(geometry, new T.MeshBasicMaterial()), model = new T.Group(), anchor = new T.Group(), scene = new T.Scene();
  root.add(arm); arm.position.y = 1; model.add(root, mesh); anchor.add(model); scene.add(anchor);
  scene.updateMatrixWorld(true); mesh.bind(new T.Skeleton([root, arm]));
  return { scene, anchor, arm, mesh, model };
}
/** Where the graphics chip draws the corner: from the bone table and the inverse that the mesh has now. */
function drawn({ mesh }) {
  const bone = new T.Matrix4().fromArray(mesh.skeleton.boneMatrices, 16);
  return new T.Vector3(0, 1.5, 0).applyMatrix4(mesh.bindMatrix).applyMatrix4(bone).applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld);
}
const frame = (b) => { b.scene.updateMatrixWorld(); b.mesh.skeleton.update(); };

test('held bones move and turn with the body, without being placed again', () => {
  const held = body(), plain = body(), hold = heldSkeleton(held.model);
  for (const b of [held, plain]) { b.arm.rotation.z = 0.7; b.anchor.position.set(3, 0.2, -5); frame(b); }
  hold.keep();
  const before = held.mesh.skeleton.boneMatrices.slice();
  for (let k = 1; k <= 3; k++) {
    for (const b of [held, plain]) { b.anchor.position.x += 0.4; b.anchor.rotation.y += 0.3; frame(b); }
    assert.ok(drawn(held).distanceTo(drawn(plain)) < 1e-5, `frame ${k}`);
  }
  assert.deepEqual(held.mesh.skeleton.boneMatrices, before);
  hold.pose();
  for (const b of [held, plain]) { b.arm.rotation.z = -0.4; frame(b); }
  assert.ok(drawn(held).distanceTo(drawn(plain)) < 1e-5, 'a new pose is drawn at once');
});

test('a pose that was not drawn yet is not held back', () => {
  const b = body(), hold = heldSkeleton(b.model);
  hold.pose(); b.arm.rotation.z = 1; hold.keep(); frame(b);
  assert.ok(Math.abs(drawn(b).x) > 0.4);
});

test('real bodies reach less far at the wheel, and the reach never jumps', () => {
  let reach = NEAR_FAR_M;
  for (let t = 0; t < 120; t++) { const was = reach; reach = bodyReach(reach, true, 1 / 60); assert.ok(was - reach < 0.5); }
  assert.equal(reach, NEAR_M);
  for (let t = 0; t < 120; t++) reach = bodyReach(reach, false, 1 / 60);
  assert.equal(reach, NEAR_FAR_M);
});

test('sidewalk groups far behind the camera wait; those beside it and park groups do not', () => {
  const view = { x: 0, z: 0, dx: 0, dz: -1 }, act = (x, z) => ({ act: true, x, z });
  assert.equal(behind(act(5, BEHIND_M + 1), view), true);
  for (const g of [act(5, BEHIND_M - 1), act(150, 0), act(0, -160), { x: 5, z: 300 }]) assert.equal(behind(g, view), false);
  assert.equal(behind(act(5, 300), null), false, 'a camera that looks down sees all around');
});
