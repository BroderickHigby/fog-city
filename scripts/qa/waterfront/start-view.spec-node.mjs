// What the recorder of a start calls missing (start-view.mjs): what the game leaves out of its pictures, not what stands still between two of them.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createLeftOut } from '../../../waterfront/air-perf/look-around.js';
import { installStartView } from './start-view.mjs';

/** A street of two houses in front of the camera, and a game that draws the ones it is told to. */
function street() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.6, .1, 1000), houses = {};
  for (const [name, x] of [['house', -4], ['tower', 4]]) {
    const house = houses[name] = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial());
    house.name = name; house.position.set(x, 0, -20); scene.add(house);
  }
  scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
  let view = null;
  const renderer = { renderBufferDirect() { view.drew(); } };
  Object.assign(globalThis, { window: globalThis, __fcFrameTest: { renderer }, __fcAirPhase: { view: { camera, scene } } });
  view = installStartView();
  view.frame(); // (the first frame: from now on it sees what is drawn)
  return {
    /** A better version of this house (or a part of it, `as`) stands at its place under the same name from now on, and waits for its program. The game says so. */
    better(name, as) { const o = houses[as] = houses[name].clone(); (globalThis.__fcAirPhase.coming ??= new WeakSet()).add(o); scene.add(o); scene.updateMatrixWorld(true); return o; },
    draws(...names) { view.frame(); for (const name of names) renderer.renderBufferDirect(camera, scene, houses[name].geometry, houses[name].material, houses[name], null); },
    missing() { view.frame(); view.note(0, true); return view.notes()[0][1].map((name) => name.split('/').at(-1)); },
  };
}

test('what the game leaves out of its pictures is missing', () => {
  const { draws, missing } = street();
  for (let i = 0; i < 4; i++) draws('house');
  assert.deepEqual(missing(), ['tower']);
});

test('frames in which the game builds and draws nothing take nothing out of the picture', () => {
  const { draws, missing } = street();
  draws('house', 'tower');
  for (let i = 0; i < 7; i++) draws();
  assert.deepEqual(missing(), []);
});

test('what was in an old picture and not in the last two is missing', () => {
  const { draws, missing } = street();
  draws('house', 'tower');
  draws('house');
  assert.deepEqual(missing(), []);
  draws('house');
  assert.deepEqual(missing(), ['tower']);
});

test('a better version that waits beside its old one takes nothing out of the picture', () => {
  const { better, draws, missing } = street();
  better('house', 'new house');
  for (let i = 0; i < 4; i++) draws('house', 'tower');
  assert.deepEqual(missing(), []);
});

test('nor does one with a name of its own that waits in the list of the gates (a palm that comes nearer)', () => {
  const { better, draws, missing } = street();
  better('house', 'near house').name = 'near house';
  globalThis.__fcAirPhase.coming = null;
  for (let i = 0; i < 4; i++) draws('house', 'tower');
  assert.deepEqual(missing(), ['near house']);
  (globalThis.__fcAirPhase.leftOut = createLeftOut()).whenDrawn([globalThis.__fcAirPhase.view.scene.children.at(-1)], () => {});
  assert.deepEqual(missing(), []);
  for (let i = 0; i < 4; i++) draws('tower');
  assert.deepEqual(missing().sort(), ['house', 'near house']);
});

// (where two parts of the new one have the same name and the same middle, the recorder asks for the last of them)
test('with the old one gone from the picture it is missing, though another part of the new one is drawn', () => {
  const { better, draws, missing } = street();
  better('house', 'new roof');
  better('house', 'new wall');
  for (let i = 0; i < 4; i++) draws('tower');
  assert.deepEqual(missing(), ['house']);
  for (let i = 0; i < 4; i++) draws('tower', 'new roof');
  assert.deepEqual(missing(), ['house']);
});
