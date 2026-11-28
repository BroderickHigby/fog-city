import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import * as T from 'three';
import {prepareWorld} from '../world.mjs';
import {meshGroundHeight,buildWorld} from '../../src/sim/world.ts';
import {segmentCrossesWall} from '../../src/sim/boundary.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {makeCar} from '../../src/sim/car.ts';
import {advanceCab} from '../journey.mjs';
import {createWestBluff} from './west-bluff.js';
import {MARINE_LINE} from './corridor.mjs';
import {wharfOpenWater} from './wharf-water.js';
import {hutRing,HUT_ID} from './west-bluff-site.mjs';

const file=name=>fs.readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const json=name=>JSON.parse(file(name));
const {world}=prepareWorld(file('world.colliders.bin'),json('roads.json'),json('boundary.json'));
const site=createWestBluff(new T.Scene(),(x,z)=>meshGroundHeight(world,x,z));
const walkWorld={...world,walkableGround:site.deckAt};
const drive={steer:0,brake:0,throttle:1,actions:0};

test('the long fishing deck is accessible along its full neck through the promenade opening',()=>{
  const start=[-6777.8,-1442.9],end=[-6728.5,-1535.5],dx=end[0]-start[0],dz=end[1]-start[1];
  assert.equal(segmentCrossesWall(world.walls,...start,...end),false);
  let walker=makeFoot(start[0],site.deckAt(...start),start[1],Math.atan2(dx,-dz));
  for(let i=0;i<3300;i++) walker=stepFoot(walkWorld,walker,drive,[],site.nearby(walker));
  assert.ok(walker.z < -1532 && walker.z > -1551, JSON.stringify(walker));
  assert.ok(Math.abs(walker.y-site.deckAt(walker.x,walker.z))<.02);
  for(const [x,z] of [[-6728.5,-1535.5],[-6717,-1536],[-6690,-1522]])assert.ok(Number.isFinite(site.deckAt(x,z)));
});

test('the surveyed water clip preserves Marine Drive, the shop apron, and both dry ends of the quay',()=>{
  for(const p of [[-6775,-1460],[-6770,-1460],[-6758,-1447],[-6747,-1441],[-6737,-1435],[-6685,-1525]])assert(wharfOpenWater(...p),p);
  for(const p of [[-6778,-1443],[-6761,-1412],[-6799,-1430],[-6848,-1458],[-6768,-1426],[-6872,-1450]])assert(!wharfOpenWater(...p),p);
  // Both edges and the centerline of both 11 m Marine Drive records.
  for(let i=1;i<MARINE_LINE.length;i++){
    const [ax,az]=MARINE_LINE[i-1],[bx,bz]=MARINE_LINE[i],len=Math.hypot(bx-ax,bz-az);
    for(let along=0;along<=len;along++)for(const offset of [-5.5,0,5.5]){
      const x=ax+(along*(bx-ax)-offset*(bz-az))/len,z=az+(along*(bz-az)+offset*(bx-ax))/len;
      assert(!wharfOpenWater(x,z),[x,z]);
    }
  }
});

test('the Marine Drive railing is continuous for a walking body and a cab at the sea edge',()=>{
  const empty=buildWorld([]),x=-7077;
  let foot=makeFoot(x,0,-1501.75,0),cab=makeCar(x,-1498.15,0,0);
  for(let i=0;i<360;i++){
    foot=stepFoot(empty,foot,drive,[],site.nearby(foot));
    cab=advanceCab(empty,cab,drive,site.nearby(cab));
  }
  assert.ok(foot.z> -1505.3&&foot.z < -1504);
  assert.ok(cab.z> -1504&&cab.z< -1501);
  assert.deepEqual(site.nearby({x:0,z:0}),[]);
});

test('the store matches the shipped surveyed footprint and the photo-facing gable stays visible',()=>{
  const record=json('t-14_-3.collider.json').buildings.find(b=>b.id===HUT_ID);
  assert.deepEqual(record.footprint,hutRing);
  const hut=site.group.getObjectByName('Warming Hut · Presidio Building 983');
  const bounds=new T.Box3().setFromObject(hut);assert.ok(bounds.max.y>record.topY-.85&&bounds.max.y<record.topY+.85);
  site.update({x:-7290,z:-1650});assert.equal(site.group.visible,true);
  site.update({x:0,z:0});assert.equal(site.group.visible,false);
});

import {circleBlockedBand} from '../../src/sim/world.ts';
import {hutLocal,hutPoint,shopLeaf} from './west-bluff-site.mjs';

test('a shopper opens the hinged door, clears its leaf and the solid walls, browses and walks back out',()=>{
  const at=(u,v)=>{const [x,z]=hutPoint(u,v);return {x,z};};
  const phases=new Set(),car=at(-12,3),view=at(-5,-4);
  let crossings=0,previousU=-6,maxU=-6,closedInside=false;
  for(let i=0;i<4200;i++){
    const [p]=site.tick(view,car,null,1/60),state=site.shopInfo(),[u]=hutLocal(p.x,p.z);
    maxU=Math.max(maxU,u);phases.add(state.phase);
    assert.equal(circleBlockedBand(world,p.x,p.z,.31,p.y+.12,p.y+1.65),false);
    for(let k=0;k<8;k++){
      const [x,z]=shopLeaf(state.angle,k/7);
      assert.ok(Math.hypot(x-p.x,z-p.z)>.33,'visitor intersects moving leaf');
    }
    if((u-.63)*(previousU-.63)<0){crossings++;assert.ok(state.angle>1.47);}
    if(state.phase==='browsing'&&state.angle<.02)closedInside=true;
    previousU=u;
  }
  assert.ok(crossings>=2);assert.ok(maxU>6.9);assert.ok(closedInside);assert.ok(site.shopInfo().visits>0);
  for(const phase of ['approaching','entering','browsing','leaving','outside'])assert.ok(phases.has(phase));
  // A walker can use the same threshold. Solid siding beside it remains solid.
  const side=at(.13,2.8);assert.equal(circleBlockedBand(world,side.x,side.z,.31,3.6,5),true);
  let player=at(-1.2,0);
  for(let i=0;i<180;i++)site.tick(view,car,player,1/60);
  assert.ok(site.shopInfo().angle>1.50);
  for(let u=-1.20;u<=2.05;u+=.1){
    player=at(u,-.13);
    assert.equal(circleBlockedBand(world,player.x,player.z,.32,3.6,5),false);
    assert.ok(site.nearby(player).filter(o=>!o.person).every(o=>Math.hypot(o.x-player.x,o.z-player.z)>o.r+.32));
  }
});
