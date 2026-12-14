import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Scene} from 'three';
import {addMira} from './index.js';
import {buildWorld,circleBlockedBand,meshGroundHeight,pointInPolygon} from '../../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../../src/sim/foot.ts';
import {registerStreetCrowns} from '../../street-canopy/inventory.mjs';
import {cafe,grade,elevation,towerRing,podiumRing,formerBuildings,replaceMiraSite} from './site.mjs';
import {coffeeFloor,coffeeFootWorld} from './entry.mjs';
import sites from './trees.json' with {type:'json'};

const read=file=>JSON.parse(fs.readFileSync(new URL('../../../public/tiles/sf/'+file,import.meta.url)));
const tile=read('t0_1.collider.json'), replacement=replaceMiraSite(tile), street=buildWorld([replacement]);
const foot={...coffeeFootWorld(street),walkableGround:coffeeFloor}, edge=elevation(towerRing[0],towerRing[1]);
function xy(u,d){const [x,,z]=edge.point(u,0,d);return [x,z];}
const blocked=(w,u,d)=>circleBlockedBand(w,...xy(u,d),.31,grade+.12,grade+1.75);
test('Saint Frank fills the storefront on approach, releases the sign and restores it on return',t=>{
  const previous=globalThis.document;
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  let signs=0;
  globalThis.document={createElement(){signs++;return {getContext:()=>({fillText(){}})};}};
  const scene=new Scene(), shop=()=>scene.getObjectByName('Saint Frank Coffee · 120 Folsom');
  const distant=addMira(scene);
  distant.update(0,0);
  assert.equal(signs,0);
  assert.equal(shop(),undefined);
  distant.dispose();
  assert.equal(scene.children.length,0);
  const mira=addMira(scene);
  mira.update(...xy(cafe.door,12));
  const front=shop();
  assert.ok(front?.visible);
  let released=0;
  front.traverse(part=>part.material?.map?.addEventListener('dispose',()=>released++));
  mira.update(201+240,618);
  assert.equal(front.visible,false);
  mira.update(...xy(cafe.door,-1));
  assert.equal(shop(),front);
  assert.equal(signs,1);
  mira.update(0,0);
  assert.equal(shop(),undefined);
  assert.equal(released,1);
  mira.update(...xy(cafe.door,12));
  assert.ok(shop()?.visible);
  assert.equal(signs,2);
  mira.dispose();
  assert.equal(scene.children.length,0);
});

test('modern parts replace only the two obsolete Folsom hulls',()=>{
  assert.equal(replaceMiraSite(replacement),replacement);
  for(const building of tile.buildings)assert.equal(replacement.buildings.includes(building),!formerBuildings.some(old=>old.id===building.id));
  const [tower,wing]=replacement.buildings.slice(-2);
  assert.equal(tower.footprint,towerRing);assert.equal(wing.footprint,podiumRing);
  assert.equal(tower.topY-grade,121.92);
  for(const u of [8,cafe.door,36,48,62]){
    assert.ok(blocked(street,u,-1));assert.ok(!blocked(street,u,2),'clear sidewalk '+u);
  }
});
test('a pedestrian can cross the open double door in both directions while glass and furniture stay solid',()=>{
  assert.ok(blocked(street,cafe.door,-1));
  for(const d of [1,.5,0,-.5,-1,-1.5])assert.ok(!blocked(foot,cafe.door,d));
  for(const [u,d] of [[cafe.door-3,.02],[cafe.door+1.7,-.68],[cafe.door,-3.8],[cafe.door,-6.55]])assert.ok(blocked(foot,u,d));
  const [x,z]=xy(cafe.door,2), [tx,tz]=xy(cafe.door,-1.4);
  let feet=makeFoot(x,meshGroundHeight(foot,x,z),z,Math.atan2(tx-x,z-tz));
  for(const [gx,gz] of [[tx,tz],[x,z]]){
    feet={...feet,heading:Math.atan2(gx-feet.x,feet.z-gz)};
    for(let i=0;i<260 && Math.hypot(feet.x-gx,feet.z-gz)>.10;i++)
      feet=stepFoot(foot,feet,{throttle:.52,steer:0,brake:0,actions:0},[],[],coffeeFloor);
    assert.ok(Math.hypot(feet.x-gx,feet.z-gz)<.11,'walked through the entrance');
    if(gx===tx)assert.ok(Math.abs(feet.y-coffeeFloor(tx,tz))<.01);
  }
});
test('each photographed Folsom planting registers once, outside the mapped buildings',()=>{
  const trees=registerStreetCrowns(read('street-trees.json')).trees;
  for(const [id] of sites.rows) {
    const matches=trees.filter(t=>t[0]===id);assert.equal(matches.length,1);
    const [,x,z]=matches[0];
    assert.ok(!pointInPolygon(x,z,towerRing) && !pointInPolygon(x,z,podiumRing));
    assert.ok(!circleBlockedBand(street,x,z,.4,grade,grade+1.75));
  }
});
