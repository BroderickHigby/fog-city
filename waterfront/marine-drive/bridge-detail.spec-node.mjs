// The bridge detail kit: what it reads out of the cable mesh and how much it draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readCables, towerPanels, saddleHousings, addBridgeDetail, STAGES, TOWER_Z, NEAR_M, LINE_FROM_M, LINE_VERTEX } from './bridge-detail.js';

/** A cable mesh in the model's layout: hexagon rings every 20 m and one slanted rope box every 15 m. */
function cableGeometry() {
  const p = [];
  for (const side of [1, -1]) {
    for (let z = -1600; z <= 480; z += 20) {
      const y = 80 + Math.abs(((z + 640) % 1280)) * .05;
      for (const [dx, dy] of [[.46, 0], [.23, -.4], [-.23, -.4], [-.46, 0], [-.23, .4], [.23, .4]]) p.push(side * (15 + dx), y + dy, z);
    }
    for (let z = -1595; z <= 470; z += 15) {
      for (const dz of [-.08, .08]) for (const dx of [-.07, .07]) { p.push(side * (15 + dx), 100, z + dz); p.push(side * (13.3 + dx), 70, z + dz); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}

test('readCables finds every rope and both cable centre lines', () => {
  const { ropes, cables } = readCables(cableGeometry().getAttribute('position'));
  assert.equal(ropes.length, 2 * 138);
  for (const r of ropes) {
    assert.ok(Math.abs(Math.abs(r.top[0]) - 15) < .01 && Math.abs(Math.abs(r.foot[0]) - 13.3) < .01);
    assert.ok(Math.abs(r.top[1] - 100) < 1e-3 && Math.abs(r.foot[1] - 70) < 1e-3);
    assert.ok(Math.abs(r.top[2] - r.foot[2]) < 1e-3);
  }
  assert.equal(cables.length, 2);
  for (const line of cables) {
    assert.equal(line.length, 105);
    for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i][2] - line[i - 1][2] - 20) < 1e-3);
    assert.ok(Math.abs(Math.abs(line[0][0]) - 15) < 1e-3);
  }
});

test('tower panels stay on the legs, step in with each stage and keep their budget', () => {
  const panels = towerPanels();
  const triangles = panels.position.length / 9;
  assert.equal(triangles, 2 * 2 * (STAGES.length - 1) * 6 * 12);
  assert.equal(panels.uv.length / 2, panels.position.length / 3);
  let reach = 0;
  for (let i = 0; i < panels.position.length; i += 3) {
    const x = Math.abs(panels.position[i]), y = panels.position[i + 1];
    const z = Math.min(...TOWER_Z.map((t) => Math.abs(panels.position[i + 2] - t)));
    assert.ok(x > 11.5 && x < 23.6 && z < 9.1 && y > 12 && y < 224, `panel vertex off the leg: ${x}, ${y}, ${z}`);
    reach = Math.max(reach, x);
  }
  assert.ok(reach > 23, 'the lowest stage stands proud of the leg');
  for (let i = 1; i < panels.uv.length; i += 2) assert.ok(panels.uv[i] >= 0 && panels.uv[i] <= 1);
  assert.equal(saddleHousings().position.length / 9, 4 * 3 * 12);
});

test('addBridgeDetail adds one far mesh and a near group, once', () => {
  const model = new THREE.Group(), host = new THREE.Group();
  host.name = 'golden_gate_bridge';
  const paint = new THREE.MeshStandardMaterial({ name: 'paint_bridge_orange', color: '#c8704f' });
  const cables = new THREE.Mesh(cableGeometry(), paint);
  cables.name = 'cables';
  const towers = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'light_tower_flood' }));
  host.add(cables, towers);
  model.add(host);
  const air = { uniforms: {}, pars: '', mix: '#include <opaque_fragment>' };
  const made = addBridgeDetail(model, paint, air);
  assert.equal(made.ropes, 276);
  assert.equal(made.farTriangles, 2 * (276 + 2 * 104));
  assert.ok(made.nearTriangles < 6000, `near level is ${made.nearTriangles} triangles`);
  assert.equal(made.nearWithinM, NEAR_M);
  assert.equal(host.children.length, 4);
  assert.equal(addBridgeDetail(model, paint, air), made);
  assert.equal(host.children.length, 4);
  const far = host.getObjectByName('gg-detail-lines'), near = host.getObjectByName('gg-detail-near');
  assert.equal(near.getObjectByName('gg-detail-tower-panels').material, towers.material);
  // The near level switches on distance to the towers.
  const camera = new THREE.PerspectiveCamera();
  const renderer = { getDrawingBufferSize: (v) => v.set(1120, 660) };
  camera.position.set(900, 5, -300); camera.updateMatrixWorld();
  far.onBeforeRender(renderer, null, camera);
  assert.equal(near.visible, true);
  camera.position.set(3200, 5, 400); camera.updateMatrixWorld();
  far.onBeforeRender(renderer, null, camera);
  assert.equal(near.visible, false);
  assert.equal(addBridgeDetail(new THREE.Group(), paint, air), null);
});

test('on the bridge no cable grows into a sheet: every line is cut off in front of the eye, before it is widened', () => {
  // (the shader's own three lines, run here for a piece that passes the eye: 8 m behind it to 20, 60 or 200 m ahead)
  const cut = LINE_VERTEX.indexOf('mvPosition = mix(mvPosition, ggOther'), wide = LINE_VERTEX.indexOf('gl_Position = projectionMatrix * mvPosition');
  assert.ok(cut > 0 && wide > cut, 'cut before the projection');
  const run = (here, there) => new Function('mvPosition', 'ggOther', 'mix', `let gl_Position; ${LINE_VERTEX
    .slice(LINE_VERTEX.indexOf('float ggHere'), wide).replace('float ggHere', 'let ggHere')}; return [-mvPosition.z, -ggOther.z];`)(
    { z: -here }, { z: -there }, (a, b, k) => ({ z: a.z + (b.z - a.z) * k }));
  for (const [a, b] of [[-8, 60], [60, -8], [-8, 200], [29, 31]]) for (const depth of run(a, b)) assert.ok(depth >= LINE_FROM_M - 1e-6, `${a} to ${b} m: drawn at ${depth} m`);
  assert.deepEqual(run(80, 95), [80, 95]);
  assert.match(LINE_VERTEX, /ggHere <= 0\.0 && ggThere <= 0\.0\) \{ gl_Position = vec4\(2\.0/, 'a piece wholly nearer is not drawn');
});
