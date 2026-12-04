import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createHarbor, createHarborSteps } from './index.js';

test('incremental harbor assembles off-scene and publishes the same complete view', () => {
  const opts = {ground: () => -2, surveyedFuelDock: true};
  const sync = createHarbor(new Scene(), opts), scene = new Scene();
  const iterator = createHarborSteps(scene, opts);
  let result, yields = 0;
  do {
    assert.equal(scene.children.length,0);
    result = iterator.next();
    if (!result.done) yields++;
  } while (!result.done);
  assert.ok(yields > 10);
  const staged = result.value;
  assert.equal(scene.children.length,1); assert.equal(scene.children[0],staged.group);
  const camera={x:-3990,z:-1221}; sync.update(camera,10); staged.update(camera,10);
  assert.deepEqual(staged.plan,sync.plan);
  assert.deepEqual(staged.info().triangles,sync.info().triangles); assert.equal(staged.info().draws,sync.info().draws);
  for (const [i,m] of staged.group.children.entries()) {
    const other=sync.group.children[i];
    assert.equal(m.name,other.name);
    for(const [k,v] of Object.entries(m.geometry.attributes)) assert.deepEqual(v.array,other.geometry.attributes[k].array);
    assert.deepEqual(m.geometry.index?.array,other.geometry.index?.array);
    assert.deepEqual(m.instanceMatrix?.array,other.instanceMatrix?.array);
  }
  sync.dispose(); staged.dispose(); assert.equal(scene.children.length,0);
});
