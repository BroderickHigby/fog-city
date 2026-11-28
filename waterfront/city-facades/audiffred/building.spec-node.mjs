import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {audiffredGeometry, audiffredParcel} from './building.js';

test('1 Mission replaces only its original hull and keeps the surveyed street edges', () => {
  const url=new URL('../../../public/tiles/sf/t0_0.collider.json',import.meta.url);
  const tile=JSON.parse(readFileSync(url,'utf8'));
  const source=tile.buildings.find(building=>building.id===audiffredParcel.id);
  assert.deepEqual(audiffredParcel.footprint,source.footprint);
  assert.equal(audiffredParcel.baseY,source.baseY);
  assert.equal(audiffredParcel.topY,source.topY);
  const geo=audiffredGeometry(), p=geo.getAttribute('position'), uv=geo.getAttribute('uv');
  assert.equal(p.count,uv.count);
  for (const [x,z] of source.footprint) {
    assert.ok(Array.from({length:p.count},(_,i)=>i).some(i=>
      Math.abs(p.getX(i)-x)<.02 && Math.abs(p.getZ(i)-z)<.02 && p.getY(i)<source.baseY+5));
  }
  geo.computeBoundingBox();
  assert.ok(geo.boundingBox.max.y>source.baseY+13 && geo.boundingBox.max.y<source.baseY+14);
  assert.ok(geo.index.count/3<10000,'bounded stand-alone mesh');
  geo.dispose();
});
