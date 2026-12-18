import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Raycaster, Vector3 } from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { CURB_WIDTH } from '../curbs.mjs';
import { inReach, makeClassifier } from '../load-time/policy.mjs';
import policy from '../load-time/policy.json' with { type:'json' };
import { loadRaceCity } from '../race/field-table.mjs';
import { addApproach } from './approach.js';
import { roadDistance } from '../wet-pavement/road-distance.js';
import { CLIFF_VIEW, X, Y, Z } from './site.mjs';

const {world,roads}=await loadRaceCity();
const ground=(x,z)=>meshGroundHeight(world,x,z);
const roadClearance=roadDistance(roads,5);

test('both stone maps stream at the Cliff House and Hyde Pier, away from the race start',()=>{
  const {placesFor}=makeClassifier(policy);
  const [x,y,z]=CLIFF_VIEW.eye;
  for(const name of ['cobblestones','cobblestones-normal']) {
    const site=placesFor('asset:'+name+'.webp');
    assert.ok(inReach(site,{x,y,z}));
    assert.ok(inReach(site,{x:-2400,z:-1250}));
    assert.ok(!inReach(site,{x:0,z:0}));
  }
});

test('on both detail levels the stone follows the rendered ground across the bend and the grass clears the sidewalk',()=>{
  for(const low of [true,false]) {
    const root=new Group();
    root.position.set(X,Y,Z);
    addApproach(root,ground,low);
    root.updateMatrixWorld(true);
    const paving=root.getObjectByName('Cliff House · stone approach');
    for(const mesh of root.children) {
      const grass=mesh.name==='Cliff House · sea grass';
      const {position,normal}=mesh.geometry.attributes;
      const p=new Vector3(), middle=new Vector3();
      for(let i=0;i<position.count;i++) {
        p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
        assert.ok(roadClearance(p.x,p.z)>(grass?CURB_WIDTH:1));
        if(grass) {
          if(i%3!==2) assert.ok(p.y<=ground(p.x,p.z),'grass root on slope');
          continue;
        }
        assert.ok(normal.getY(i)>.7);
        middle.add(p);
        if(i%3===2) {
          middle.divideScalar(3);
          const delta=middle.y-ground(middle.x,middle.z);
          assert.ok(delta>0 && delta<.01,'no triangle bridging the terrain');
          middle.set(0,0,0);
        }
      }
    }
    const down=new Raycaster(new Vector3(),new Vector3(0,-1,0));
    for(const [u,v] of [[20,133],[13,149],[11,163],[9,172]]) {
      down.ray.origin.set(X+u,45,Z+v);
      assert.ok(down.intersectObject(paving).length,'walk to the front stair');
    }
  }
});
