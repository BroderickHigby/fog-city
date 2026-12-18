// Civic Center Plaza layer: node --test waterfront/city-hall/plaza.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createPlaza, plazaGround, walkLoops } from './plaza.js';

const glbJson = (f) => {
  const b = readFileSync(new URL(`../../public/models/${f}`, import.meta.url));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
};
const plaza = (() => { const j = glbJson('city-hall.glb'); return j.nodes[j.scenes[0].nodes[0]].extras.plaza; })();

test('the model gives the two groves and a ground grid for the plaza', () => {
  assert(plaza.trees.length >= 100 && plaza.trees.length <= 200, `${plaza.trees.length} trees`);
  const left = plaza.trees.filter(([x]) => x < 0).length;
  assert.equal(left, plaza.trees.length - left, 'two equal groves either side of the axis');
  for (const [x, , z] of plaza.trees) {
    assert(Math.abs(x) > plaza.promenade[1], 'no tree on the promenade');
    assert(z < plaza.z[1] && z > plaza.z[0], 'trees inside the plaza (Polk to Larkin)');
  }
  assert.equal(plaza.ground.y.length, plaza.ground.nx * plaza.ground.nz);
});

test('the pollarded planes stay lower than the first cornice (8.6 m) and walkers walk', () => {
  const root = new T.Group();
  const p = createPlaza(root, plaza);
  root.updateMatrixWorld(true);
  const crowns = root.getObjectByName('city-hall plaza crowns');
  crowns.geometry.computeBoundingBox();
  const top = crowns.geometry.boundingBox.max.y * 1.08 + 0.05;
  assert(top > 5 && top < 6.6, `crown top ${top.toFixed(2)} m`);
  for (let t = 0; t < 4; t++) p.update(new T.Vector3(0, 2, -150), t, 0);
  assert.equal(p.info().posed, true);
  assert(p.info().walkers >= 20 && p.info().walkers <= 30);
  p.update(new T.Vector3(0, 2, -150), 5, 1);
  assert(p.info().walkers < 20, 'fewer people after dark');
  p.update(new T.Vector3(3000, 400, 0), 6, 0);
  assert.equal(p.info().posed, false, 'nobody is posed from far away');
});

test('the walk loops stay on the plaza and the ground grid interpolates', () => {
  for (const loop of walkLoops(plaza)) for (const [x, z] of loop) {
    assert(Math.abs(x) < 90 && z <= plaza.z[1] && z >= plaza.z[0], `${x},${z}`);
  }
  const g = { x0: 0, z0: 0, step: 10, nx: 2, nz: 2, y: [0, 1, 2, 3] };
  assert.equal(plazaGround(g, 5, 5), 1.5);
  assert.equal(plazaGround(null, 5, 5), 0);
});
