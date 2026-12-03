import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {buildWorld} from '../../src/sim/world.ts';
import {cableCar} from './cable-car.js';
import {addTurnaround} from './turnaround.js';
import {stationIds,carPlaces,turntable,parkTrees,replaceTurnaroundTile} from './turnaround-site.mjs';

test('both levels retain the full clerestory and car 23’s three photographed body panels',()=>{
  for(const detail of [false,true]){
    const group=cableCar(23,detail);
    const box=new T.Box3().setFromObject(group.children[0]);
    assert.ok(box.max.y>=3.36&&box.min.y<=.01&&box.max.z-box.min.z>=8.46);
    assert.equal(group.children.length,3);
    assert.equal(group.children[2].geometry.attributes.position.count,30);
    assert.ok(group.children[0].geometry.attributes.position.count>1500);
    assert.equal(cableCar(12,detail).children.length,2);
  }
});
test('the former survey huts disappear once from both the streetscape and building collision list',()=>{
  const records=stationIds.map(id=>({id})),keep={id:'neighbour'},original={buildings:[...records,keep]};
  const tile=replaceTurnaroundTile(original);
  assert.deepEqual(tile.buildings,[keep]);assert.deepEqual(tile.turnaroundSources,records);
  assert.deepEqual(original.buildings,[...records,keep]);assert.equal(replaceTurnaroundTile(tile),tile);
});
test('the cables, kiosk and park plantings share their surveyed extent and remain parked at all detail levels',()=>{
  assert.ok(Math.hypot(carPlaces[0].center[0]-turntable[0],carPlaces[0].center[1]-turntable[1])<1);
  const scene=new T.Scene(),world=buildWorld([]);
  const site=addTurnaround(scene,world);
  for(const {center:[x,z]} of carPlaces){
    assert.ok(site.nearby({x,z}).some(p=>p.r>1));
    const car=site.group.children.find(g=>g.isLOD&&Math.abs(g.position.x-x)<.01);
    assert.ok(car&&car.levels[1].hysteresis>0);
  }
  for(const [,x,z] of parkTrees)assert.ok(site.nearby({x,z}).some(p=>Math.hypot(x-p.x,z-p.z)<.001));
  assert.deepEqual(site.nearby({x:0,z:0}),[]);
});
test('25 to 40 riders wait in the queue rails, with the line\'s own eleven', async () => {
  const {queueRiders} = await import('./turnaround.js');
  const n = queueRiders().length + 11;
  assert.ok(n >= 25 && n <= 40, `${n} riders`);
  const scene = new T.Scene(), site = addTurnaround(scene, buildWorld([]), {line: true});
  assert.ok(site.riders && site.riders.children.every((m) => m.isInstancedMesh && m.count === queueRiders().length));
});
