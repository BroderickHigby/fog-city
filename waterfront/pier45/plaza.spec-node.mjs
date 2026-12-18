import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {PIER45_PLAZA_TREES, correctPier45PlazaStreetDetail} from './plaza-site.mjs';
import {addPier45Plaza} from './plaza.js';

const read = name => JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${name}.json`, import.meta.url)));
const node = 'n25594000';
test('Jefferson and Taylor retains all four controlled approach edges and other intersections', () => {
  const source = {furniture:read('street-furniture'), signs:read('street-signs')};
  const result = correctPier45PlazaStreetDetail(source);
  assert.equal(result.furniture.signals.length, source.furniture.signals.length);
  assert.equal(result.signs.corners.length, source.signs.corners.length - 1);
  source.furniture.signals.forEach((before, index) => {
    const after = result.furniture.signals[index];
    if (before.node !== node) assert.equal(before, after);
    else {
      const {x,z,...control} = before;
      assert.deepEqual(after, {...control, x:after.x, z:after.z});
    }
  });
  const westFacing = result.furniture.signals.find(s => s.id === `sig:${node}:c7457000`);
  assert.ok(westFacing.x > -1937.98 && westFacing.z > -1423.65);
  assert.ok(Math.sin(westFacing.heading) < -.95);
  const byId = new Map(result.signs.corners.map(c => [c.id,c]));
  for(const old of source.signs.corners) if (old.node !== node) assert.equal(byId.get(old.id),old);
  assert.deepEqual(correctPier45PlazaStreetDetail(result),result);
});
test('The plaza, both halves of Jefferson and the east-gable parking court have distinct trees and wells', () => {
  const file = read('street-trees'), ids = new Set(file.trees.map(t=>t[0]));
  const trees = PIER45_PLAZA_TREES;
  assert.equal(trees.filter(t=>file.classes[t[3]]==='palm').length,6);
  const broadleaves = trees.filter(t=>file.classes[t[3]]==='broadleaf');
  assert.equal(broadleaves.filter(t=>t[2] > -1440 && t[1] < -1860).length,4);
  assert.equal(broadleaves.filter(t=>t[2] > -1440 && t[1] >= -1860).length,4);
  assert.equal(broadleaves.filter(t=>t[2] <= -1440 && t[1] > -1825).length,4);
  for (const [id,x,z] of trees) {
    assert.ok(!ids.has(id)); ids.add(id);
    assert.ok(!file.trees.some(t=>Math.hypot(x-t[1],z-t[2])<2));
  }
  const slope = (x,z)=>3+(x+1900)*.003+(z+1400)*.002;
  const mesh = addPier45Plaza(new T.Scene(),slope);
  const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
  assert.equal(p.count,trees.length * 30);
  for (let i=0;i<p.count;++i) {
    assert.ok(Math.abs(p.getY(i)-slope(mesh.position.x+p.getX(i),mesh.position.z+p.getZ(i))-.037)<.001);
    assert.ok(n.getY(i)>.99);
  }
});
