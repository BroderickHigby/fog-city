import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,meshGroundHeight,circleBlockedBand} from '../../src/sim/world.ts';
import {makeCar} from '../../src/sim/car.ts';
import {advanceCab} from '../journey.mjs';
import {makePath,pathPoint} from '../../src/sim/roads.ts';
import {bridgeGates,addGateColliders} from './bridge-gates.mjs';
import {smoothStreetTile} from './street-grade.mjs';
import {addPlazaLawns,sidewalkFinish} from './neighborhoods.mjs';
import {createDrivingSurface} from '../landscape/driving-surface.mjs';
import {lawnList} from '../../src/render/lawns.ts';
import {adopt} from '../load-time/start-area.mjs';

const base=new URL('../../public/tiles/sf/',import.meta.url);
const read=n=>fs.readFileSync(new URL(n,base));
const roads=JSON.parse(read('roads.json')), tiles=decodeColliderPack(read('world.colliders.bin')).tiles;
test('bridge closures stop a moving taxi across the mapped ramp and leave room below an elevated closure',()=>{
  const gates=bridgeGates(roads,()=>5);
  assert.equal(gates.length,17);
  const empty=buildWorld([]);
  const world=buildWorld(addGateColliders(tiles.map(t=>({...t,ground:null,buildings:[]})),gates));
  for(const g of gates){
    const along=[-g.rz,g.rx],heading=Math.atan2(along[0],-along[1]);
    for(const offset of [-g.half+1,0,g.half-1]){
      const start=g.at(offset,-7);
      function drive(w){
        let car={...makeCar(...start,heading,5),speed:18};
        for(let i=0;i<35;i++)car=advanceCab(w,car,{steer:0,brake:0,throttle:1,actions:0},[],[],1,undefined,undefined,base=>({...base,h:5,slopeF:0,slopeR:0}));
        return (car.x-g.x)*along[0]+(car.z-g.z)*along[1];
      }
      assert.ok(drive(empty)>0 && drive(world)<0,g.id+' lateral '+offset);
    }
    assert.equal(circleBlockedBand(world,g.x,g.z,.32,.2,1.9),false);
  }
});
test('ordinary-street correction smooths short bumps on Powhattan and keeps the block end elevations',()=>{
  const raw=buildWorld(tiles),smooth=buildWorld(tiles.map(smoothStreetTile));
  const edge=roads.edges.find(e=>e.id==='c10715000'),path=makePath(edge.points.map(p=>p[0]),edge.points.map(p=>p[1]));
  function height(w,s){const p=pathPoint(path,s);return meshGroundHeight(w,p.x,p.z);}
  function roughness(w){const values=[];for(let s=4;s<path.len-4;s+=2)values.push(Math.abs(height(w,s)-(height(w,s-3)+height(w,s+3))/2));return values.sort((a,b)=>a-b)[Math.floor(values.length*.95)];}
  assert.ok(roughness(smooth)<.7*roughness(raw));
  for(const s of [0,path.len])assert.equal(height(raw,s),height(smooth,s));
});
test('mapped plaza turf and sidewalk finishes stop at the street',()=>{
  const lawns=addPlazaLawns({grass:[]});
  assert.equal(lawns.grass.length,4);
  const surface=createDrivingSurface(roads,lawns);
  assert.equal(surface.kind(-690,-815),'meadow');
  assert.equal(surface.kind(-698,-770),'pavement');
  assert.equal(sidewalkFinish('Market St',-1100,1100),-1);
  assert.equal(sidewalkFinish('Van Ness Ave',-2650,-200),-2);
  assert.equal(sidewalkFinish('Market St',-4400,2500),0);
});

test('the lawns are read once, also when the street tables are put together again for the whole city',()=>{
  const source=JSON.parse(read('street-grass.json')),start=addPlazaLawns(source),lawns=lawnList(start);
  assert.equal(lawns.count,source.grass.length+4);
  adopt(start,addPlazaLawns(source));
  assert.equal(lawnList(start),lawns);
});

test('25th Street keeps the hillside profile while the cab and asphalt share a gentle sideways slope', async () => {
  const { gradePotreroTile, potreroRoadGrade } = await import('./potrero.mjs');
  const { heightOnField } = await import('../../src/sim/world.ts');
  const oldTiles = ['t-2_9', 't-1_9'].map(id => smoothStreetTile(JSON.parse(read(id + '.collider.json'))));
  const fitted = oldTiles.map(gradePotreroTile);
  const edge = roads.edges.find(e => e.id === 'c1416000');
  const path = makePath(edge.points.map(p => p[0]), edge.points.map(p => p[1]));
  function heightAt(group, station, offset = 0) {
    const center = pathPoint(path, station);
    const a = pathPoint(path, Math.max(0, station - .5));
    const b = pathPoint(path, Math.min(path.len, station + .5));
    const length = Math.hypot(b.x-a.x,b.z-a.z);
    const x = center.x + offset * (b.z-a.z) / length;
    const z = center.z - offset * (b.x-a.x) / length;
    const tile = group.find(t => t.tileId === 't' + Math.floor(x/500) + '_' + Math.floor(z/500));
    return heightOnField(tile.ground, x, z);
  }
  function drop(group,s,halfWidth) {
    return Math.abs(heightAt(group,s,halfWidth) - heightAt(group,s,-halfWidth));
  }
  const halfWidth = edge.widthM * .46;
  assert.ok(drop(oldTiles,57,halfWidth) > 2.5);
  assert.ok(drop(fitted,57,halfWidth) < .26);
  for (const s of [34,49,57,75,89,105]) {
    assert.ok(drop(fitted,s,.8) < .09, 'wheel-to-wheel slope at ' + s);
    assert.ok(Math.abs(heightAt(fitted,s) - heightAt(oldTiles,s)) < .13, 'hill profile at ' + s);
  }
  for (const z of [4820,4830,4840,4850]) {
    const height = potreroRoadGrade(-500,z,NaN);
    assert.ok(Number.isFinite(height));
    for (const {ground} of fitted) assert.equal(heightOnField(ground,-500,z),height);
  }
  assert.equal(potreroRoadGrade(-480,4000,8),8);
});

test('the Lincoln Boulevard approach near Storey keeps its hill without folding the lane or sidewalk', async () => {
  const {gradeLincolnTile,lincolnRoadGrade}=await import('./lincoln.mjs');
  const {heightOnField}=await import('../../src/sim/world.ts');
  const edge=roads.edges.find(e=>e.id==='c19445000');
  const path=makePath(edge.points.map(p=>p[0]),edge.points.map(p=>p[1]));
  const loaded=new Map();
  function at(s,d) {
    const p=pathPoint(path,s), x=p.x-p.tz*d,z=p.z+p.tx*d;
    const id='t'+Math.floor(x/500)+'_'+Math.floor(z/500);
    if (!loaded.has(id)) {
      const tile=JSON.parse(read(id+'.collider.json'));
      loaded.set(id,[tile.ground,gradeLincolnTile(tile).ground]);
    }
    const [old,g]=loaded.get(id);
    const h=heightOnField(g,x,z);
    assert.ok(Math.abs(h-lincolnRoadGrade(x,z,heightOnField(old,x,z)))<1e-4);
    return h;
  }
  for(let s=6;s<path.len-6;s+=2) {
    for(const d of [-8,0,8]) {
      const kink=Math.abs(at(s,d)-(at(s-5,d)+at(s+5,d))/2);
      assert.ok(kink<(d===0?.065:.18),'grade at '+s+', lateral '+d+' = '+kink);
    }
    assert.ok(Math.abs(at(s,5)-at(s,-5))<.18);
  }
  assert.ok(Math.abs(at(12,0)-at(path.len-12,0))>2);
});
