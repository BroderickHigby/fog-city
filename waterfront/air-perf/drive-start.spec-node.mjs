import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Vector3, Sphere } from 'three';
import { startingTiles, createDriveStart, nearStartingDraw } from './drive-start.mjs';
import { createStartHold } from './ready.js';

test('starting street includes the next tile within the driving envelope', () => {
  const bounds = [[0,0,500,500],[500,0,1000,500],[0,500,500,1000],[500,500,1000,1000]];
  const specs = new Map(bounds.map((bbox,i)=>[String(i),{bbox}]));
  const t = {specs, idAt:()=> '0', around:()=>[...specs.keys()]};
  assert.deepEqual(startingTiles(t,400,400),['0','1','2']);
  assert.deepEqual(startingTiles(t,490,490),['0','1','2','3']);
});

test('a completed camera render with all local materials and geometry is required', () => {
  const c={}, s={}, at={x:0,z:0};
  let waiting='street collision';
  const check=createDriveStart({ camera:c,scene:s,at,street:()=>waiting });
  const obj={matrixWorld:new Matrix4().makeTranslation(300,0,100)};
  const geo={boundingSphere:new Sphere(new Vector3(),12)};
  assert.equal(check.ready,false);
  check.begin(); check.drawn(); assert.equal(check.info().reason,'street collision');
  waiting=null;check.begin();check.held(c,s,geo,obj,'visible shader');check.held({},s,null,null,'reflections');check.drawn();
  assert.equal(check.ready,true);
  obj.matrixWorld.makeTranslation(35,0,6);check.begin();check.held(c,s,geo,obj,'visible texture');check.drawn();
  assert.equal(check.ready,false);
  check.begin();check.drawn();assert.equal(check.ready,true);
  obj.matrixWorld.makeTranslation(200,0,0);
  obj.boundingSphere=new Sphere(new Vector3(-100,0,0),5);
  assert.ok(nearStartingDraw(obj,geo,at),'instanced geometry can extend into the camera block');
});

test('a pending Drive may start on local readiness without releasing a held tour', () => {
  let street=false, world=false;
  const q=createStartHold({ready:choice=>world || (choice==='driver' && street)});
  assert.equal(q.ask('driver'),false);
  street=true;assert.equal(q.take(),'driver');
  assert.equal(q.ask('tour'),false);assert.equal(q.take(),null);
  world=true;assert.equal(q.take(),'tour');
});
