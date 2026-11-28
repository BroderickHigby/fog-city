import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {pointInPolygon} from '../../src/sim/world.ts';
import {addFerryArch} from './ferry-arch.js';
import {ARCH_SOURCE,archPoint,archRectangle,replaceFerryArchTile} from './ferry-arch-site.mjs';

test('the measured headhouse replaces the solid survey block with an open portal and a closed approach barrier',()=>{
  const source={id:ARCH_SOURCE,footprint:archRectangle(-12,12,-4,4),baseY:0,topY:17.07};
  const original={buildings:[source]},tile=replaceFerryArchTile(original);
  const blocks=(u,y,d)=>{const [x,,z]=archPoint(u,y,d);return tile.buildings.some(b=>
    (b.underY??b.baseY)<=y && y<b.topY && pointInPolygon(x,z,b.footprint));};
  assert.equal(original.buildings[0],source);
  assert.equal(blocks(0,3.2,0),false);
  assert.equal(blocks(8,3.2,0),true);
  assert.equal(blocks(0,13,0),true);
  assert.equal(blocks(0,2,28.48),true);
  const scene=new T.Scene(),view=addFerryArch(scene,{tiles:[tile]});
  assert.deepEqual(view.replacedBuildings,[source]);scene.updateMatrixWorld(true);
  const [near,far]=view.group.children;const at=archPoint(0,6.5,6.1),to=archPoint(0,6.5,0);
  const ray=new T.Raycaster(new T.Vector3(...at),new T.Vector3(...to).sub(new T.Vector3(...at)).normalize(),0,16);
  for(const mesh of [near,far])assert.equal(ray.intersectObject(mesh).length,0);
  assert.ok(near.geometry.attributes.position.count>far.geometry.attributes.position.count*2);
  view.update(new T.Vector3(-1730,5,-1528));assert.ok(near.visible&&!far.visible);
  view.update(new T.Vector3(-1730,5,-1100));assert.ok(!near.visible&&far.visible);
  view.update(new T.Vector3(-1730,5,-1210));assert.ok(far.visible);
});
