import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLookAround, mayPrepare, GIVE_UP_FRAMES, UNASKED_FRAMES, MAX_OPEN, NEW_PER_FRAME, RADIUS_M, AHEAD_S } from './look-around.js';
import { installLookAround, lookAround } from '../../src/render/look-around.ts';

const box = (x, z) => {
  const m = new T.Mesh(new T.BoxGeometry(2, 2, 2), new T.MeshBasicMaterial());
  m.position.set(x, 0, z); m.updateMatrixWorld(true); m.geometry.computeBoundingSphere();
  return m;
};
function setup(...meshes) {
  const root = new T.Group(), open = new Set();
  let t = 1000;
  root.add(...meshes);
  const picker = createLookAround({ open, now: () => t });
  return { root, open, picker, frame: (way) => { t += 16; picker.frame(root, { x: 0, z: 0 }, way); } };
}

test('prepares what is near and not yet drawn, nearest first, a few at a time', () => {
  const near = box(0, 20), mid = box(60, 0), rest = Array.from({ length: 30 }, (_, i) => box(-70 - i, 0)), far = box(0, RADIUS_M + 40), shown = box(5, 5);
  const s = setup(far, ...rest, mid, near, shown);
  s.picker.reached(shown);
  s.frame();
  assert.deepEqual([...s.open], [near, mid]);
  assert.equal(NEW_PER_FRAME, 2);
  for (let i = 0; i < 20; i++) { for (const o of s.open) s.picker.asked(o); s.frame(); }
  assert.equal(s.open.size, MAX_OPEN);
  assert.ok(!s.open.has(shown) && !s.open.has(far));
});

test('an object leaves once every part of it got through the gates, and is not picked again', () => {
  const a = box(0, 20), s = setup(a);
  s.frame();
  s.picker.asked(a); s.picker.asked(a); s.picker.reached(a); // (one of two parts still waits for its picture)
  s.frame();
  assert.ok(s.open.has(a));
  s.picker.asked(a); s.picker.asked(a); s.picker.reached(a); s.picker.reached(a);
  s.frame();
  assert.equal(s.open.size, 0);
  assert.equal(s.picker.stats.prepared, 1);
  for (let i = 0; i < 60; i++) s.frame();
  assert.equal(s.open.size, 0);
});

test('an object that never gets ready gives its place back', () => {
  const s = setup(box(0, 20));
  for (let i = 0; i < GIVE_UP_FRAMES + 3; i++) { for (const o of s.open) s.picker.asked(o); s.frame(); }
  assert.equal(s.open.size, 0);
  assert.equal(s.picker.stats.gaveUp, 1);
  const quiet = setup(box(0, 20));
  for (let i = 0; i < UNASKED_FRAMES + 2; i++) quiet.frame();
  assert.equal(quiet.open.size, 0);
  assert.equal(quiet.picker.stats.unasked, 1);
});

test('reaches further along the way the car goes, and leaves hidden objects and draw hooks alone', () => {
  const ahead = box(0, RADIUS_M + 60), hidden = box(0, 10), mirror = box(10, 0);
  hidden.visible = false; mirror.onBeforeRender = () => {};
  assert.equal(mayPrepare(mirror), false);
  const still = setup(ahead, hidden, mirror); still.frame();
  assert.equal(still.open.size, 0);
  const s = setup(ahead, hidden, mirror); s.frame({ x: 0, z: 80 / AHEAD_S });
  assert.deepEqual([...s.open], [ahead]);
});

test('an object being prepared passes the view test from behind the camera, others do not', () => {
  installLookAround();
  const camera = new T.PerspectiveCamera(); camera.updateMatrixWorld();
  const view = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const behind = box(0, 50), other = box(0, 50);
  lookAround.add(behind);
  assert.equal(view.intersectsObject(behind), true);
  assert.equal(view.intersectsObject(other), false);
  lookAround.delete(behind);
  assert.equal(view.intersectsObject(behind), false);
});
