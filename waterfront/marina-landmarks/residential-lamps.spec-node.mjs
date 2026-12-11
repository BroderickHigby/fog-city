import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { createRoadside } from '../roadside.js';
import { makeCurbs } from '../curbs.mjs';
import { marinaLamps } from './residential-lamps.mjs';
import { buildTileProps } from '../../src/render/props.ts';

const dir = new URL('../../public/tiles/sf/',import.meta.url);
const read = name => readFileSync(new URL(name,dir));
const { world,roads,route } = prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));

test('Marina lights keep surveyed SFPUC feet and the south curb on divided blocks',()=>{
  const points = marinaLamps(roads,route), mapped = points.filter(p=>p.id.startsWith('sfpuc:'));
  assert.equal(mapped.length,8);
  assert.equal(mapped.filter(p=>p.style==='lantern').length,4);
  const pole = mapped.find(p=>p.id==='sfpuc:B09P0098');
  assert.deepEqual([pole.x,pole.z],[-3431.57,-1061.02]);
  assert.ok(points.filter(p=>p.id.startsWith('residential')).length>25);
  for (const [i,l] of points.entries()) {
    if (l.style==='lantern') assert.ok(route.nearest(l.x,l.z).d < -6);
    for (const other of points.slice(i+1)) assert.ok(Math.hypot(l.x-other.x,l.z-other.z)>8);
  }
});

test('residential lantern, glazing and pool respond to the collision and shift reset',()=>{
  const scene = new T.Scene();
  globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}), fillRect(){}, beginPath(){}, arc(){}, fill(){}, moveTo(){}, lineTo(){}, stroke(){}, fillText(){}})})};
  let street;
  try { street=createRoadside(scene,route,world,makeCurbs(route,roads,world),roads); } finally { delete globalThis.document; }
  const pole=scene.getObjectByName('waterfront-lantern-frames'),lens=scene.getObjectByName('waterfront-lantern-lenses');
  assert.ok(pole.isInstancedMesh && lens.isInstancedMesh && pole.count>=25);
  const at = (mesh,index)=>{const m=new T.Matrix4(); mesh.getMatrixAt(index,m); return m;};
  const origin=at(pole,0);const x=origin.elements[12],z=origin.elements[14];
  const car={x,z,speed:14,lateral:0};
  const obstacle=street.nearby(car).find(o=>Math.hypot(o.x-x,o.z-z)<.001 && o.body?.key.startsWith('sfpuc:'));
  assert.ok(obstacle);
  const pool=scene.children.find(m=>m.isInstancedMesh&&m.geometry.type==='PlaneGeometry'&&m.count===pole.count);
  const light=at(pool,0), emitter=scene.getObjectByName('waterfront-lantern-emitters');
  street.setWeather('dusk');
  assert(emitter.material.visible && emitter.material.opacity>.5);
  const emission=at(emitter,0);
  street.update(.7,[{key:obstacle.body.key,speed:14,nx:-1,nz:0}]);
  assert.equal(street.breakables.count(),1);
  assert.ok(!at(pole,0).equals(origin));assert.ok(at(lens,0).equals(at(pole,0)));
  assert.equal(at(pool,0).determinant(),0);
  assert.equal(at(emitter,0).determinant(),0);
  assert.ok(!street.nearby(car).some(o=>o.body?.key===obstacle.body.key));
  street.reset();
  assert.equal(street.breakables.count(),0);
  assert(at(emitter,0).equals(emission));
  street.setWeather('clear');assert.equal(emitter.material.visible,false);
  assert.ok(at(lens,0).equals(origin)&&at(pole,0).equals(origin)&&at(pool,0).equals(light));
});

test('the shared tile mast keeps its frame/glass pivot and removes and restores all night lighting',()=>{
  const material = new T.MeshStandardMaterial();
  const props = buildTileProps([{x:4,z:5,heading:0,v:0}],[],()=>2,{lampPole:material,lampHead:material},
    {pool:new T.MeshBasicMaterial(),glow:new T.PointsMaterial()});
  const pole=props.group.getObjectByName('lamp-poles'),lens=props.group.getObjectByName('lamp-heads');
  const matrix=new T.Matrix4(),original=new T.Matrix4();
  pole.getMatrixAt(0,original);lens.getMatrixAt(0,matrix);
  assert.deepEqual(matrix.elements,original.elements);
  const before=Array.from(props.lampHeads);
  const pool=props.group.getObjectByName('lamp-pools');
  pole.userData.setLampPower(0,false);
  assert.ok(props.lampHeads[0]>1e6);
  pool.getMatrixAt(0,matrix);assert.equal(matrix.determinant(),0);
  pole.userData.setLampPower(0,true);
  pool.getMatrixAt(0,matrix);assert.ok(matrix.determinant()>0);
  assert.deepEqual(Array.from(props.lampHeads),before);
  props.dispose();
});
