import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {pointInPolygon} from '../../src/sim/world.ts';
import {wharfHeight,decks} from '../fishermans-wharf/sites.mjs';
import {landings,FLOAT_TOP} from './boarding.mjs';
import {addPier41Landings} from './landings.js';

test('each surveyed gangway seats its whole toe on its own float and meets the quay',()=>{
  const scene=new T.Scene(),model=addPier41Landings(scene);
  scene.updateMatrixWorld(true);
  const mesh=scene.children[0];
  for(const gate of landings){
    for(const side of [-.93,.93]) {
      const [x,,z]=gate.point(gate.end,side);
      assert.ok(pointInPolygon(x,z,gate.ring),'Gate '+gate.gate+' toe corner');
    }
    const start=gate.point(gate.start,0);
    assert.ok(decks.some(d=>d.name==='Quayside'&&pointInPolygon(start[0],start[2],d.ring)));
    for(const t of [.06,.5,.96]){
      const [x,y,z]=gate.point(gate.start+(gate.end-gate.start)*t,0);
      assert.ok(Math.abs(model.deckHeight(x,z)-y)<1e-6);
      assert.equal(wharfHeight(x,z),model.deckHeight(x,z));
      const ray=new T.Raycaster(new T.Vector3(x,8,z),new T.Vector3(0,-1,0));
      const heights=ray.intersectObject(mesh).map(h=>h.point.y);
      assert.ok(heights.some(h=>Math.abs(h-y)<.001),'Gate '+gate.gate+' floor surface');
      if(t>.1)assert.ok(heights.every(h=>h<y+.7),'Open passenger route');
    }
    for(const [ex,ez] of gate.board){
      const center=gate.ring.reduce((a,p)=>[a[0]+p[0]/gate.ring.length,a[1]+p[1]/gate.ring.length],[0,0]);
      const x=ex+(center[0]-ex)*.04,z=ez+(center[1]-ez)*.04;
      assert.equal(wharfHeight(x,z),FLOAT_TOP);
      const ray=new T.Raycaster(new T.Vector3(x,6,z),new T.Vector3(0,-1,0));
      assert.ok(ray.intersectObject(mesh).every(h=>h.point.y<=FLOAT_TOP+.07),'Gate '+gate.gate+' boarding break');
    }
    const [wx,,wz]=gate.point(gate.span*.65,3.1);
    assert.equal(model.deckHeight(wx,wz),null);assert.equal(wharfHeight(wx,wz),null);
  }
});

test('four gate numbers and dock geometry have finite bounds and hide at distance',()=>{
  const scene=new T.Scene(),model=addPier41Landings(scene);
  for(const mesh of scene.children){
    const p=mesh.geometry.getAttribute('position');assert.ok(p.count>0);assert.ok(p.array.every(Number.isFinite));
  }
  assert.equal(scene.children[2].geometry.getAttribute('position').count,24);
  model.update({x:-1620,y:3,z:-1516});assert.ok(scene.children.every(m=>m.visible));
  model.update({x:0,y:2,z:0});assert.ok(scene.children.every(m=>!m.visible));
});
