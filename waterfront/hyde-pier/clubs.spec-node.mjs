import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Scene} from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand,pointInPolygon,groundWater} from '../../src/sim/world.ts';
import {addHydeClubs} from './clubs.js';
import {clubSourceIds,clubLaunches,clubWorld,clubFootHeight,replaceHydeClubsTile} from './clubs-site.mjs';
import {clubSandSurface,clubShoreGrade,sandPoint,sandStations,trimClubQuayside} from './clubs-shore.mjs';
import {beachY,shoreAt,shoreSurface} from '../aquatic-park/site.mjs';
import fixed from '../fishermans-wharf/decks.json' with {type:'json'};
const tile=decodeColliderPack(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url))).tiles.find(t=>t.tileId==='t-5_-3');
const updated=replaceHydeClubsTile(tile),world=buildWorld([updated]);
const before=buildWorld([tile]), model=addHydeClubs(new Scene(),world);
test('replace combined club survey while keeping the public restroom, Hyde and adjoining streets',()=>{
  assert.deepEqual(new Set(updated.hydeClubSources.map(b=>b.id)),clubSourceIds);
  assert.equal(model.replacedBuildings.length,3);
  assert.ok(updated.buildings.filter(b=>b.id.startsWith('hyde:clubs:')).length>=16);
  assert.equal(replaceHydeClubsTile(updated),updated);
  for(const b of tile.buildings.filter(b=>!clubSourceIds.has(b.id)))assert.ok(updated.buildings.includes(b));
  const occupied=(world,u,v)=>circleBlockedBand(world,...clubWorld(u,v),.20,4.1,5.7);
  for(const [u,v] of [[11,9],[40,38],[21,36],[4.8,33.5],[46,21]])assert.ok(occupied(world,u,v));
  for(const [u,v] of [[16.5,34.2],[30,43.9],[16.8,-4]])assert.equal(occupied(world,u,v),false);
  assert.equal(occupied(before,46,21),true);
});
test('both launch centre lines slope continuously across the beach with matching water priority',()=>{
  for(const [a,b,w,landing] of clubLaunches){
    const du=b[0]-a[0],dv=b[1]-a[1],l=Math.hypot(du,dv);
    const pos=(t,k)=>clubWorld(a[0]+du*t+k*dv/l,a[1]+dv*t-k*du/l);
    for(let i=1;i<100;i++){const t=i*.01,p=pos(t,0);
      assert.ok(Math.abs(clubFootHeight(...p)-(3.14-.66*t))<.0001);
      assert.equal(groundWater(world,...p),false);
    }
    assert.ok(clubFootHeight(...pos(.75,landing*.48))!==null);
    assert.equal(clubFootHeight(...pos(.75,landing*.60)),null);
    assert.equal(clubFootHeight(...pos(.95,w*.8)),null);
  }
});
test('wet sand reaches the existing cove beach and leaves Hyde’s west edge and the street intact',()=>{
  const coast=shoreAt(-2468);
  for(const t of [0,.12,.30,.53,.77,1]) {
    const [x,y,z]=sandPoint(-2468,t);
    assert.ok(Math.abs(y-beachY(coast,z-coast.z))<1e-6);
    assert.ok(Math.abs(y-clubSandSurface(x,z).y)<1e-6);
  }
  const old=fixed.find(deck=>deck.name==='Quayside'),edited=trimClubQuayside(old);
  assert.equal(trimClubQuayside(edited),edited);
  for(const [x] of sandStations.filter(v=>v[0]>-2464&&v[0]<-2416)){
    const [wx,y,z]=sandPoint(x,.53);
    assert.equal(pointInPolygon(wx,z,old.ring),true);
    assert.equal(pointInPolygon(wx,z,edited.ring),false);
    assert.ok(Math.abs(clubSandSurface(wx,z).y-y)<1e-6);
    assert.ok(clubShoreGrade(wx,z,4)<y-.8);
  }
  for(const p of [[-2401,-1435],[-2409,-1467],[-2391,-1395]])assert.ok(pointInPolygon(...p,edited.ring));
  // Two camera rays from the eastern cove used to hit the concrete quay above the sand.
  for(const p of [[-2532,-1327.7],[-2518.1,-1335.2]]){
    assert.ok(pointInPolygon(...p,old.ring));
    assert.ok(!pointInPolygon(...p,edited.ring));
    assert.equal(shoreSurface(...p)?.kind,'sand');
  }
  for(const second of fixed.filter(d=>d!==old))assert.equal(trimClubQuayside(second),second);
  for(const p of [[-2450,-1337],[-2400,-1475],[-2500,-1500]]) {
    assert.equal(clubSandSurface(...p),null);assert.equal(clubShoreGrade(...p,2.9),2.9);
  }
});
test('both street and bayside silhouettes survive the distance switch without doubling surfaces',()=>{
  const near=model.group.getObjectByName('Close boathouse exteriors'),far=model.group.getObjectByName('Cove silhouette');
  const nums=g=>g.children.reduce((a,m)=>a+m.geometry.attributes.position.count/3,0);
  assert.ok(nums(near)>nums(far));assert.ok(near.children.length<=5 && far.children.length<=4);
  for(const [cx,shown] of [[-2433,true],[-2010,false],[-2103,false],[-2154,true]]) {
    model.update({x:cx,y:7,z:-1400});assert.equal(near.visible,shown);assert.equal(far.visible,!shown);
  }
  assert.ok(model.group.getObjectByName('Club beach between Jefferson and Hyde').visible);
});
