import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Scene} from 'three';
import {createSouthWaterfront} from '../south-waterfront/index.js';
import {ferryArcadeFootWorld} from '../south-waterfront/ferry-arcade-foot.mjs';
import {makeFoot, stepFoot} from '../../src/sim/foot.ts';
import {segmentCrossesWall} from '../../src/sim/boundary.ts';
import {FERRY} from '../south-waterfront/sites.mjs';
import {ferryTransform, pointInPolygon, streetClearance, streetSegments} from '../south-waterfront/plan.mjs';
import {ferryLampGeometry,crossingStones} from './ferry-lamps.js';
import {marketGeometry,ferryStallContacts} from '../promenade/ferry-stalls.js';
import {prepareWorld} from '../world.mjs';
import {meshGroundHeight} from '../../src/sim/world.ts';

test('the two granite rows stand clear of the approach and carriageway',()=>{
  const read=file=>fs.readFileSync(new URL('../../public/tiles/sf/'+file,import.meta.url));
  const {world,roads}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const streets=streetSegments(roads);
  const f=ferryTransform();
  const sites=crossingStones(f,(x,z)=>meshGroundHeight(world,x,z));
  assert.equal(sites.length,16);
  assert.equal(new Set(sites.map(p=>p.id)).size,16);
  const [x,z]=f.toWorld(0,-10.65);
  for(const p of sites){
    assert.ok(Math.hypot(p.x-x,p.z-z)>5+p.r);
    assert.ok(streetClearance(streets,p.x,p.z)-p.r>6);
    assert.ok(p.y>2.5&&p.y<3.5);
  }
});

test('pendants share a grounded pivot, with a lamp on either side',()=>{
  const {frame,lens}=ferryLampGeometry();
  for(const g of [frame,lens]){
    g.computeBoundingBox();
    assert.ok(g.attributes.position.count/3<900);
    assert.ok(g.attributes.normal.array.every(Number.isFinite));
  }
  assert.equal(frame.boundingBox.min.y,0);
  assert.equal(frame.attributes.uv.count,frame.attributes.position.count);
  assert.ok(lens.boundingBox.min.y>6 && lens.boundingBox.max.y<6.5);
  assert.ok(lens.boundingBox.min.x<-1 && lens.boundingBox.max.x>1);
});

test('rotated market tables and physical contacts occupy the same footprint',()=>{
  const tents=[{x:10,z:15,heading:Math.PI/2},{x:35,z:15,heading:0}];
  const geometry=marketGeometry(tents,()=>3);
  assert.equal(geometry.attributes.uv.count,geometry.attributes.position.count);
  assert.ok(geometry.attributes.position.count/3<4800);
  assert.ok(geometry.attributes.position.array.every(Number.isFinite));
  assert.deepEqual(ferryStallContacts(undefined,{x:0,z:0}),[]);
  assert.deepEqual(ferryStallContacts(tents,{x:0,z:0}),[]);
  const points=geometry.attributes.position;
  for(const t of tents){
    const contacts=ferryStallContacts(tents,t);
    assert.equal(contacts.length,5);
    const {x,z}=contacts[2];
    let corners=0;
    for(let i=0;i<points.count;i++){
      if(Math.abs(points.getY(i)-3.74)>.001||Math.hypot(points.getX(i)-x,points.getZ(i)-z)<1.29)continue;
      if(Math.hypot(points.getX(i)-x,points.getZ(i)-z)>1.34)continue;
      assert.ok(contacts.some(c=>Math.hypot(c.x-points.getX(i),c.z-points.getZ(i))<c.r+.2));
      corners++;
    }
    assert.ok(corners>=4);
  }
});

test('WETA Plaza is continuous between the two buildings and stops before the road',()=>{
  const f=ferryTransform();
  const {polygon,landEdges}=FERRY.decks.find(d=>d.id==='ferry-south-basin');
  for(let station=-160;station<=-105;station+=5){
    for(let offset=0;offset<=18;offset+=2){
      assert.ok(pointInPolygon(...f.toWorld(station,offset),polygon),`gap at ${station}, ${offset}`);
    }
    assert.ok(!pointInPolygon(...f.toWorld(station,-14),polygon));
  }
  for(const [a,b] of landEdges)assert.equal(b,(a+1)%polygon.length);
});

test('walk from the Embarcadero to the WETA terrace over the old shoreline, leaving the cab boundary intact',()=>{
  const read=file=>fs.readFileSync(new URL('../../public/tiles/sf/'+file,import.meta.url));
  const {world,roads}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const sw=createSouthWaterfront(new Scene(),{world,roads,quality:'low',labels:false});
  try {
    const foot=ferryArcadeFootWorld(world);
    const f=ferryTransform(), [gx,gz]=f.toWorld(-132,27);
    for(const station of [-125,-132,-142]){
      const [x,z]=f.toWorld(station,4);
      assert.ok(segmentCrossesWall(world.walls,x,z,gx,gz));
      assert.ok(!segmentCrossesWall(foot.walls,x,z,gx,gz));
      let walker=makeFoot(x,sw.deckHeight(x,z),z,Math.atan2(gx-x,z-gz));
      const walk={throttle:1,steer:0,brake:0,actions:0};
      let closest=Infinity;
      for(let i=0;i<1000;i++){
        walker=stepFoot(foot,walker,walk,[],sw.nearby(walker),sw.deckHeight);
        assert.ok(walker.y>=3,`fell below plaza at ${walker.x}, ${walker.z}`);
        closest=Math.min(closest,Math.hypot(walker.x-gx,walker.z-gz));
      }
      assert.ok(closest<.06,`blocked ${closest} m from the terrace approaching from ${station}`);
    }
    assert.ok(segmentCrossesWall(foot.walls,gx,gz,147,77),'bay edge remains solid');
  } finally { sw.dispose(); }
});
