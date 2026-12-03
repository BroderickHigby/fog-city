// LC_ALL=C node --test waterfront/race/grid-cost.spec-node.mjs
// The race's frame cost (grid-cost.js): a caster whose sphere touches the sun's shadow box but none of
// whose triangles is in it stops casting during a race; one with triangles in the box keeps casting; a
// mover is left as it is; and at the end of the race every caster has its own castShadow back. (The
// occlusion queries need a GPU: the game checks, race-hills work folder, ab.mjs.)
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createRaceCost, RACE_COST } from './grid-cost.js';

function scene() {
  const s = new T.Scene(), camera = new T.PerspectiveCamera(56, 1.7, .15, 14000);
  camera.position.set(0, 5, 0); camera.lookAt(0, 3, -50); camera.updateMatrixWorld();
  const sun = new T.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 540, far: 945 });
  sun.shadow.camera.updateProjectionMatrix();
  const dir = new T.Vector3(.4, .8, .3).normalize();
  sun.position.copy(camera.position).addScaledVector(dir, 800); sun.target.position.copy(camera.position);
  s.add(sun, sun.target);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.camera.position.copy(sun.position); sun.shadow.camera.lookAt(sun.target.position); sun.shadow.camera.updateMatrixWorld();
  return { s, camera, sun };
}
/** Two small boxes `apart` m apart joined in one mesh: its sphere is as wide as the gap. */
function pair(ax, az, bx, bz) {
  const a = new T.BoxGeometry(4, 4, 4).translate(ax, 2, az), b = new T.BoxGeometry(4, 4, 4).translate(bx, 2, bz);
  const pos = [...a.attributes.position.array, ...b.attributes.position.array];
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const m = new T.Mesh(g, new T.MeshBasicMaterial()); m.castShadow = true; m.updateMatrixWorld();
  return m;
}

test('a caster with nothing in the shadow box stops casting in a race; one with something in it casts; all back after', () => {
  const { s, camera } = scene();
  // (far: two boxes 900 m either side of the camera; its sphere covers the shadow box, its triangles do not)
  const far = pair(-900, -200, 900, 200), near = pair(10, -10, 600, -600), mover = pair(-700, 0, 700, 0);
  s.add(far, near, mover);
  const cost = createRaceCost({ scene: s, camera });
  cost.setActive(true);
  for (let i = 0; i < 12; i++) {
    // (the mover moves every frame)
    mover.position.x = i * 3; mover.updateMatrixWorld();
    cost.frame(0);
  }
  assert.equal(far.castShadow, false, 'far caster cut');
  assert.equal(near.castShadow, true, 'a caster with a box in the shadow camera keeps casting');
  assert.equal(mover.castShadow, true, 'a mover is left as it is');
  const info = cost.info();
  assert.ok(info.cut >= 1 && info.cutTriangles >= 16, JSON.stringify(info));
  cost.setActive(false);
  assert.equal(far.castShadow, true, 'back after the race');
  // (a caster another module turns off during the race stays off after it)
  cost.setActive(true);
  for (let i = 0; i < 6; i++) cost.frame(0);
  near.castShadow = false;
  for (let i = 0; i < 6; i++) cost.frame(0);
  cost.setActive(false);
  assert.equal(near.castShadow, false);
  assert.ok(RACE_COST.pad > 0);
});

test('outside a race nothing changes', () => {
  const { s, camera } = scene();
  const far = pair(-900, -200, 900, 200);
  s.add(far);
  const cost = createRaceCost({ scene: s, camera });
  for (let i = 0; i < 12; i++) cost.frame(0);
  assert.equal(far.castShadow, true);
  assert.equal(far.layers.mask, 1);
  assert.equal(cost.info().active, false);
});
