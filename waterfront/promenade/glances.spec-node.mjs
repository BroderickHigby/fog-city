import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group, Vector3 } from 'three';
import { createGlances, glanceYaw } from './glances.mjs';

test('walkers glance at passing cars and a horn, then release the look', () => {
  const w = { id: 2, x: 0, z: 0, v: 1 };
  const car = { x: 4, z: -2, y: 0, speed: 9 };
  const yaw = (a, b, age = Infinity) => glanceYaw(a, 0, b, age, 0);
  assert.equal(yaw(w, car), -.64);
  assert.equal(yaw(w, { ...car, x: -4 }), .64);
  assert.equal(yaw(w, { ...car, z: 5 }), 0);
  assert.equal(yaw(w, { ...car, y: 5 }), 0);
  assert.equal(yaw({ ...w, dodge: {} }, car), 0);
  const still = { ...car, x: 12, speed: 0 };
  assert.equal(yaw(w, still, .05), 0);
  assert.ok(yaw(w, still, .5) < 0);
  assert.equal(yaw(w, still, 2), 0);
  assert.equal(yaw({ ...w, v: 0 }, still, .5), 0);
});

test('head yaw is world vertical on a tilted rig, bounded and reversible over many frames', () => {
  const root = new Group(), neck = new Bone(), head = new Bone();
  root.add(neck);
  neck.add(head);
  head.name = 'Bip01_Head';
  neck.rotation.set(.7, .5, -.8);
  head.quaternion.copy(neck.quaternion).invert();
  const original = head.quaternion.clone(), glances = createGlances();
  for (let i = 0; i < 120; i++) {
    glances.begin();
    assert.ok(head.quaternion.equals(original));
    glances.apply(root, -.64, 1 / 60, i > 0);
    const f = head.getWorldDirection(new Vector3()).negate();
    assert.ok(f.x > 0 && f.x <= Math.sin(.64) && Math.abs(f.y) < 1e-6);
    if (i === 119) assert.ok(f.x > .59);
  }
  glances.begin();
  glances.apply(root, 0, 1 / 60, false);
  assert.ok(head.quaternion.equals(original));
});
