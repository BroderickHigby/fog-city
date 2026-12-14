import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import * as THREE from 'three';
import {splitStreetSpans} from '../../src/io/street-spans.ts';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand,meshGroundHeight} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {DT} from '../../src/sim/contract.ts';
import {WATERFRONT_VIEWS} from '../sights/views.mjs';
import {createShopDoors,frontage,shopFloor,shopLocal,shopPoint} from './shop-entrance.mjs';
import {addEntranceBuildings} from './entrance-buildings.js';
import {AQUARIUM,SHOP,giftColumns,replacePier39EntranceTile} from './entrance-colliders.mjs';

const pack=new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url);
const tiles=decodeColliderPack(readFileSync(pack)).tiles.filter(t=>['t-4_-3','t-3_-3'].includes(t.tileId));
const retained=splitStreetSpans(tiles,'sf').tiles;
const raw=buildWorld(retained),updated=buildWorld(retained.map(replacePier39EntranceTile));
const body=(world,x,z)=>{
  const feet=Math.max(meshGroundHeight(world,x,z),3.45);
  return circleBlockedBand(world,x,z,.33,feet+.2,feet+1.9);
};

test('the Pier 39 sight sees stock immediately, and leaving frees it without resetting doors',()=>{
  const view=addEntranceBuildings(new THREE.Scene(),updated);
  const stock=()=>view.group.getObjectByName('Pier 39 souvenir displays');
  const hinge=view.group.getObjectByName('Hinged glazed door');
  assert.ok(hinge);
  assert.equal(stock(),undefined);
  view.update(new THREE.Vector3(...WATERFRONT_VIEWS['pier39-gift-shop'].eye));
  const display=stock();
  assert.ok(display);
  const freed=[];
  for(const mesh of display.children) for(const part of [mesh.geometry,mesh.material])
    part.addEventListener('dispose',()=>freed.push(part));
  function viewFrom(depth) {
    const [x,z]=shopPoint(frontage.width/2,depth);
    view.update(new THREE.Vector3(x,frontage.floor+1.6,z));
  }
  view.setShopDoor(0,.7);
  viewFrom(2);
  viewFrom(-40);
  assert.equal(stock(),display,'avoid rebuilding on a U-turn');
  viewFrom(-90);
  assert.equal(stock(),undefined);
  assert.equal(new Set(freed).size,4);
  viewFrom(-25);
  assert.ok(stock() && stock()!==display,'the shelves are back before reaching the sidewalk');
  assert.equal(view.group.getObjectByName('Hinged glazed door'),hinge);
  assert.equal(hinge.rotation.y,.7);
});

test('both glazed shop doors open for a walker, admit a return trip and close behind them',()=>{
  for(const [bank,centre] of frontage.centres.entries()) {
    const angles=[0,0], doors=createShopDoors((i,angle)=>angles[i]=angle);
    const [x,z]=shopPoint(centre,-3.6), [tx,tz]=shopPoint(centre,2.55);
    let feet=makeFoot(x,meshGroundHeight(updated,x,z),z,Math.atan2(tx-x,z-tz));
    const input={throttle:.52,steer:0,brake:0,actions:0};
    const crossed=[];
    for(const destination of [2.55,-4.5]) {
      if(destination<0) feet={...feet,heading:feet.heading+Math.PI};
      for(let tick=0;tick<420;tick++) {
        doors.step(DT,[feet]);
        feet=stepFoot(updated,feet,input,[],doors.nearby(feet),shopFloor);
        const [,depth]=shopLocal(feet.x,feet.z);
        if(destination>0?depth>=destination:depth<=destination){crossed.push(depth);break;}
      }
      if(destination>0) assert.ok(Math.abs(feet.y-frontage.floor)<.011,'feet reach the interior floor');
    }
    assert.equal(crossed.length,2,'pass through both ways at bank '+bank);
    assert.ok(Math.hypot(feet.x-x,feet.z-z)<1.5);
    for(let i=0;i<240;i++) doors.step(DT,[feet]);
    assert.deepEqual(angles,[0,0]);
    for(const s of [centre-frontage.leaf*1.5,centre+frontage.leaf*1.5]) assert.ok(body(updated,...shopPoint(s,.06)));
    assert.ok(body(updated,...shopPoint(centre,frontage.depth+.2)));
  }
});

test('level-one entrance and terrace are passable while retail walls, columns and overhead deck still block',()=>{
  assert.ok(body(raw,-1439,-1500));
  assert.ok(body(raw,-1474.05,-1465));
  const path=[[-1451,-1452],[-1444,-1474],[-1441,-1490],[-1439,-1500],[-1438,-1511]];
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.33);
    for(let j=0;j<=n;j++){
      const x=a[0]+(b[0]-a[0])*j/n,z=a[1]+(b[1]-a[1])*j/n;
      assert.equal(body(updated,x,z),false,'blocked central walk at '+[x,z].join(','));
    }
  }
  assert.equal(body(updated,-1474.05,-1465),false);
  for(const point of [[-1469,-1464],[-1430,-1461],[-1457,-1506],[-1387,-1470],giftColumns[0]]){
    assert.ok(body(updated,...point),'missing ground collision at '+point.join(','));
  }
  assert.ok(circleBlockedBand(updated,-1439,-1500,.33,7.5,8.6));
});

test('unmodified source IDs and hulls suppress baked buildings while the garage and road bridge keep their own records',()=>{
  const originals=retained.flatMap(t=>t.buildings).filter(b=>b.id===AQUARIUM||b.id===SHOP);
  const view=addEntranceBuildings(new THREE.Scene(),updated);
  assert.equal(view.replacedBuildings.length,2);
  for(const source of originals)assert.ok(view.replacedBuildings.includes(source));
  const pieces=updated.tiles.flatMap(t=>t.buildings);
  for(const b of retained.flatMap(t=>t.buildings).filter(b=>b.id.startsWith(SHOP+':span:')))assert.ok(pieces.includes(b));
  for(const tile of updated.tiles)assert.equal(replacePier39EntranceTile(tile),tile);
  view.update(new THREE.Vector3(-850,12,-1507));
  assert.equal(view.group.children[0].visible,false);
  assert.ok(view.group.children[1].visible);
  view.update(new THREE.Vector3(-997,12,-1507));
  assert.ok(view.group.children[1].visible);
  view.update(new THREE.Vector3(-1040,12,-1507));
  assert.ok(view.group.children[0].visible);
});
