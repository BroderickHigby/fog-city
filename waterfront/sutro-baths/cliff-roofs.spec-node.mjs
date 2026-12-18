import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { SURFACES } from '../marina-houses/surfaces.js';
import { slateRoofs } from './cliff-roofs.js';

test('hip, spire and dormer slates share one scale and run level around every eave',()=>{
  const roofs=slateRoofs(), house=new Group();
  roofs.hip(0,8.2,0,25.4,6.68,43.4,4,.54);
  roofs.hip(11,11,-19,6,7,6,8,.027);
  roofs.slope([0,9,-2],[0,9,2],[1,12,2],[1,12,-2]);
  const {geometry}=roofs.finish(house,false);
  assert.equal(house.children.length,1);
  const {position,normal,uv}=geometry.attributes;
  assert.equal(position.count,(4+8+1)*6);
  for(let i=0;i<position.count;i+=6) {
    const width=Math.hypot(position.getX(i)-position.getX(i+1),position.getZ(i)-position.getZ(i+1));
    assert.ok(Math.abs(width-Math.abs(uv.getX(i)-uv.getX(i+1))*SURFACES.roofSlate.sizeM)<.00001);
    assert.equal(uv.getY(i),uv.getY(i+1));
    assert.equal(uv.getY(i+2),uv.getY(i+5));
    assert.ok(uv.getY(i)<uv.getY(i+2));
    assert.ok(normal.getY(i)>0 && normal.getY(i+3)>0);
  }
});
