import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {buildWorld,groundWater,meshGroundHeight} from '../../src/sim/world.ts';
import {addPier41Vessels} from './vessels.js';
import {surveyPier41WaterTile} from './water.mjs';
import {landings} from './boarding.mjs';

test('the full moored ferry envelope stays over surveyed water at each level of detail',()=>{
  // A deliberately dry coarse tile exposes regressions in the sub-cell shoreline correction.
  const tile={tileId:'t-4_-4',buildings:[],ground:{x0:-2000,z0:-2000,nx:51,nz:51,cellSizeM:10,
    heights:Array(51*51).fill(.8),water:Array(51*51).fill(0)}};
  const world=buildWorld([surveyPier41WaterTile(tile)]);
  const group=addPier41Vessels(new T.Scene(),0), point=new T.Vector3();
  group.updateMatrixWorld(true);
  assert.equal(group.children.length,2);
  for(const lod of group.children){
    assert.equal(lod.levels[1].distance,220);
    const near=lod.levels[0].object.geometry.attributes.position.count;
    const far=lod.levels[1].object.geometry.attributes.position.count;
    assert.ok(far<near/2);
    for(const {object} of lod.levels.slice(0,2)){
      const positions=object.geometry.attributes.position;
      for(let i=0;i<positions.count;i++){
        point.fromBufferAttribute(positions,i).applyMatrix4(object.matrixWorld);
        assert.equal(groundWater(world,point.x,point.z),true);
        assert.equal(meshGroundHeight(world,point.x,point.z),0);
      }
    }
  }
  for(const landing of landings.slice(0,2)){
    const [x,,z]=landing.point(landing.span*.55,0);
    assert.equal(groundWater(world,x,z),false);
    const cx=landing.ring.reduce((sum,[x])=>sum+x,0)/landing.ring.length;
    const cz=landing.ring.reduce((sum,[,z])=>sum+z,0)/landing.ring.length;
    assert.equal(groundWater(world,cx,cz),false);
  }
  // The survey must not change the rest of the tile or modify its source raster.
  assert.equal(groundWater(world,-1700,-1500.5),false);
  assert.equal(meshGroundHeight(world,-1700,-1500.5),.8);
  assert.equal(tile.ground.surveyedWater,undefined);
  assert.equal(surveyPier41WaterTile({...tile,tileId:'t-4_-3'}).ground,tile.ground);
});
