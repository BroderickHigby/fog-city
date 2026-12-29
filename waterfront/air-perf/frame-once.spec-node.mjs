import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createFrameOnce } from './frame-once.mjs';

test('one picture: bones are calculated in the first pass, and again in the next picture', () => {
  const scene = new T.Scene(), bone = new T.Bone(); scene.add(bone); scene.updateMatrixWorld(true);
  const skeleton = new T.Skeleton([bone]), once = createFrameOnce();
  const pass = () => { scene.updateMatrixWorld(); skeleton.update(); return skeleton.boneMatrices[12]; };
  try {
    bone.position.x = 2;
    assert.deepEqual(once.onceAFrame(() => [pass(), pass(), pass()]), [2, 2, 2]);
    assert.deepEqual([once.stats.bones, once.stats.bonesSaved], [1, 2]);
    bone.position.x = 5;
    assert.deepEqual(once.onceAFrame(() => [pass(), pass()]), [5, 5]);
    // outside a picture (warm-up, a baked stand-in, the album) every pass calculates anew
    bone.position.x = 6; assert.equal(pass(), 6);
    bone.position.x = 7; assert.equal(pass(), 7);
    // a drawing that fails does not leave the pictures stopped
    assert.throws(() => once.onceAFrame(() => { pass(); throw new Error('lost'); }), /lost/);
    bone.position.x = 9; assert.equal(pass(), 9);
  } finally { once.dispose(); }
  assert.equal(Object.hasOwn(T.Skeleton.prototype, 'update'), true);
});
