// A body that keeps its pose: no bone work in those frames, and the drawn body still goes where its anchor goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { heldSkeleton } from './held-skeleton.mjs';
import { castGroup } from './activities.mjs';
import { Figures } from './figures.js';
import { lookLike } from './near-bodies.js';
import { solvePose } from './rig.mjs';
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

test('sidewalk groups out of the picture wait; those in it, close ones and park groups do not', () => {
  const view = { x: 0, z: 0, dx: 0, dz: -1 }, act = (x, z) => ({ act: true, radius: 2, x, z });
  for (const g of [act(5, BEHIND_M + 1), act(150, 0), act(-60, 10)]) assert.equal(behind(g, view), true);
  // (44 degrees to each side is the edge of the picture; 55 still counts as in it)
  for (const deg of [0, 30, 44, 55]) for (const m of [45, 100, 160]) assert.equal(behind(act(Math.sin(deg * Math.PI / 180) * m, -Math.cos(deg * Math.PI / 180) * m), view), false, `${deg} degrees at ${m} m`);
  for (const g of [act(5, BEHIND_M - 1), { x: 5, z: 300 }]) assert.equal(behind(g, view), false);
  assert.equal(behind(act(5, 300), null), false, 'a camera that looks down sees all around');
});

test('a far person drawn again from the kept parts is the same as a person drawn new', () => {
  const figures = new Figures(8);
  const person = castGroup({ id: 1, seed: 7, activity: 'hula-hoops', radius: 2 })[0], look = lookLike(person), j = solvePose(person.d, {});
  const parts = () => Object.entries(figures.m).filter(([, e]) => e.n).map(([k, e]) => [k, e.n, [...e.mesh.instanceMatrix.array.slice(0, e.n * 16)], [...e.mesh.instanceColor.array.slice(0, e.n * 3)]]);
  figures.begin(); figures.marks(); figures.person([4, 1, -9], 0.8, j, person.d, look);
  const fresh = parts(); let tape = figures.tape();
  figures.begin(); figures.replay(tape); assert.deepEqual(parts(), fresh); assert.ok(fresh.length > 4);
  // the same memory for another pose: the older parts are gone
  figures.begin(); figures.marks(); figures.person([40, 1, -9], 0.1, j, person.d, look); const moved = parts(); tape = figures.tape(tape);
  figures.begin(); figures.replay(tape); assert.deepEqual(parts(), moved);
});
