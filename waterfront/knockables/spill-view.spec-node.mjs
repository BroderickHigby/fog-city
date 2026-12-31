// The trash of a struck bin is drawn where it lies, from the very first bin of a drive (spill-view.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { SPILL } from './knocks.mjs';
import { createSpillView } from './spill-view.js';

const piece = (x, z) => ({ x, y: 0.2, z, cy: 0.05, q: [0, 0, 0, 1] });
/** Knocks with `pieces` lying about: [kind, body]; changes() goes up when the list changes. */
function fakeKnocks() {
  let changes = 0, pieces = [];
  return {
    set(list) { pieces = list; changes++; },
    changes: () => changes, moving: () => false,
    spilled(fn) { for (const [kind, body] of pieces) fn(kind, body); },
  };
}

test('the first bin of a drive draws its own pieces where they lie, and nothing at the origin', () => {
  const scene = new T.Scene(), knocks = fakeKnocks(), view = createSpillView(scene, knocks);
  view.update();
  assert.equal(scene.children.length, 0, 'nothing is made before a bin is struck');
  const [bag, cup] = SPILL.kinds;
  knocks.set([[bag, piece(120, -40)], [cup, piece(121, -41)], [cup, piece(122, -39)]]);
  view.update();
  assert.equal(view.count(), 3);
  const drawn = Object.fromEntries(scene.children.map((m) => [m.name, m.count]));
  assert.equal(drawn[bag], 1);
  assert.equal(drawn[cup], 2);
  const at = new T.Vector3(), m = new T.Matrix4();
  for (const mesh of scene.children) {
    assert.equal(mesh.visible, mesh.count > 0, mesh.name);
    for (let i = 0; i < mesh.count; i++) {
      at.setFromMatrixPosition((mesh.getMatrixAt(i, m), m));
      assert.ok(Math.hypot(at.x, at.z) > 100, `${mesh.name} piece ${i} stands at ${at.x.toFixed(1)}, ${at.z.toFixed(1)}`);
    }
  }
  // (and the next frame, with nothing new, keeps them)
  view.update();
  assert.equal(view.count(), 3);
});
