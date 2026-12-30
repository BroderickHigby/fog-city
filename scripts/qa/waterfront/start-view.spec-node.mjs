// What the recorder of a start calls missing (start-view.mjs): what the game leaves out of its pictures, not what stands still between two of them.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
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
    /** A better version of this house stands at its place under the same name from now on, and waits for its program. The game says so. */
    better(name) { const o = houses[name].clone(); globalThis.__fcAirPhase.coming = new WeakSet([o]); scene.add(o); scene.updateMatrixWorld(true); },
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

test('what was in an old picture and not in the last three is missing', () => {
  const { draws, missing } = street();
  draws('house', 'tower');
  for (let i = 0; i < 3; i++) draws('house');
  assert.deepEqual(missing(), ['tower']);
});

test('a better version that waits beside its old one takes nothing out of the picture', () => {
  const { better, draws, missing } = street();
  better('house');
  for (let i = 0; i < 4; i++) draws('house', 'tower');
  assert.deepEqual(missing(), []);
});

test('and with the old one gone from the picture too it is missing', () => {
  const { better, draws, missing } = street();
  better('house');
  for (let i = 0; i < 4; i++) draws('tower');
  assert.deepEqual(missing(), ['house']);
});
