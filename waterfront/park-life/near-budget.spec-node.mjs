// The frame budget of skinned people: few on a busy street, and their bones stay out of three's draw walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { placeGroups } from './places.mjs';
import { ACT_NEAR_MAX, NEAR_M, skinnedFirst } from './index.js';
import { hideBones } from '../../src/render/bone-walk.ts';
import { installHiddenMatrixSkip } from '../air-perf/hidden-matrix.js';

test('the placed street acts carry their mark, so the limit on their skinned people applies', () => {
  const groups = placeGroups();
  assert.ok(groups.filter((g) => g.act).length > 10);
  assert.ok(groups.some((g) => !g.act));
  const act = groups.find((g) => g.act), park = groups.find((g) => !g.act), adult = { kind: 'adult' };
  const list = Array.from({ length: 12 }, (_, i) => ({ g: act, m: adult, dist: 20 - i }));
  assert.deepEqual(skinnedFirst(list).map((e) => e.dist), [9, 10, 11, 12, 13].slice(0, ACT_NEAR_MAX));
  assert.equal(skinnedFirst(list.map((e) => ({ ...e, g: park }))).length, 12);
  assert.equal(skinnedFirst([{ g: park, m: adult, dist: NEAR_M + 1 }]).length, 0);
});

test('nobody behind the camera takes a body from the people in the picture', () => {
  const g = {}, m = { kind: 'adult' }, view = { x: 0, z: 0, dx: 0, dz: -1 };
  const at = (wx, wz) => ({ g, m, wx, wz, dist: Math.hypot(wx, wz) });
  const list = [at(0, 12), at(10, 0), at(0, -40), at(8, -20), at(0, 3)];
  assert.deepEqual(skinnedFirst(list, 60, view), [list[4], list[3], list[2]]);
  assert.equal(skinnedFirst([{ ...at(0, -40), g: { act: true } }], 60, view).length, 0, 'the street acts keep the short range');
});

test('hidden bones are still posed by the matrix walk, and a bone that carries a mesh stays shown', () => {
  installHiddenMatrixSkip();
  const scene = new T.Scene(), root = new T.Group(), top = new T.Bone(), hand = new T.Bone();
  scene.add(root); root.add(top); top.add(hand); hand.position.y = 1;
  hideBones(root);
  assert.equal(top.visible, false);
  root.position.x = 5; hand.position.y = 2; scene.updateMatrixWorld();
  assert.deepEqual(new T.Vector3().setFromMatrixPosition(hand.matrixWorld).toArray(), [5, 2, 0]);
  const other = new T.Group(), bone = new T.Bone(); other.add(bone); bone.add(new T.Mesh());
  hideBones(other);
  assert.equal(bone.visible, true);
});
