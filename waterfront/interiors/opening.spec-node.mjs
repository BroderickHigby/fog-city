// What an outside model has inside a room goes, and all the rest of it stays (opening.js cutRoom).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { cutRoom } from './opening.js';

const LO = [-2, 0, -3], HI = [2, 5, 3];
/** The area of the model outside the room, and inside it, from many points on each triangle. */
function areas(model) {
  let inside = 0, all = 0;
  const [a, b, c, p] = Array.from({ length: 4 }, () => new THREE.Vector3());
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const { index, attributes: { position: at } } = o.geometry, n = index ? index.count : at.count, corner = (v, i) => v.fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
    for (let i = 0; i < n; i += 3) {
      corner(a, i); corner(b, i + 1); corner(c, i + 2);
      const area = new THREE.Triangle(a, b, c).getArea(); all += area;
      p.copy(a).add(b).add(c).divideScalar(3);
      if ([p.x, p.y, p.z].every((q, k) => q > LO[k] + 1e-4 && q < HI[k] - 1e-4)) inside += area;
    }
  });
  return { inside, all };
}

test('a wall through the room is cut round it, a wall beside it is not touched', () => {
  const model = new THREE.Group(), through = new THREE.Mesh(new THREE.PlaneGeometry(20, 20)), beside = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).translate(0, 0, 9));
  through.position.set(1, 3, 0); model.add(through, beside);
  const was = beside.geometry;
  cutRoom(model, [LO, HI]);
  const { inside, all } = areas(model);
  assert.ok(inside < 1e-6, inside + ' square meters left in the room');
  assert.ok(Math.abs(all - (400 + 16 - 20)) < 1e-3, all + ' square meters');
  assert.equal(beside.geometry, was);
});

test('copies of a landmark share their shape: the other copy keeps its wall', () => {
  const shape = new THREE.PlaneGeometry(20, 20), one = new THREE.Group().add(new THREE.Mesh(shape)), other = new THREE.Mesh(shape);
  cutRoom(one, [LO, HI]);
  assert.equal(other.geometry.index.count, 6);
  assert.notEqual(one.children[0].geometry, shape);
});
