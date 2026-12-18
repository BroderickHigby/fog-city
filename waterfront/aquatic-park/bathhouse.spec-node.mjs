import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {Kit, createMaterials} from '../marina-landmarks/geometry.js';
import {bathhouse, museumSignSlot, museumStreetSignSlot} from './bathhouse.js';
import {SHOREFRONT_Y, museumPoint} from './site.mjs';

const geometry=new Kit(createMaterials()), detail=new Kit(geometry.materials);
bathhouse(geometry,detail,()=>5.9);
const near=new T.Group();
geometry.build(near,'museum');
const ray=new T.Raycaster();
const cast=(s,t,h,dir)=>{
  const [x,z]=museumPoint(s,t);
  ray.set(new T.Vector3(x,SHOREFRONT_Y+h,z),new T.Vector3(...dir).normalize());
  return ray.intersectObjects(near.children,false)[0];
};
const across=[.1587,0,.9873], down=[0,-1,0];

test('the five cove openings retain their setback when approached from the beach',()=>{
  for(let i=0;i<5;i++){
    const a=23.1+i*6.75;
    const inside=cast(a+2.82,-12,6.5,across);
    assert.ok(inside.distance>7.95 && inside.distance<8.2);
    if(i<4) {
      const pier=cast(a+6.1,-12,6.5,across);
      assert.ok(pier.distance>5.7 && pier.distance<5.9);
    }
  }
});
test('the exposed aft and forward decks fit the independent roof trace',()=>{
  for(const [s,t,top] of [[12,2,11.05],[24,2,15.4],[40,0,18.8],[50,2,15.4],[63,2,13.81],[69,2,11.05]]){
    const hit=cast(s,t,30,down);
    assert.ok(Math.abs(hit.point.y-SHOREFRONT_Y-top)<.015,`roof at ${s},${t}: ${hit.point.y}`);
  }
});
test('signs sit just in front of opaque fascia on opposite sides',()=>{
  const signs=[museumSignSlot(),museumStreetSignSlot()];
  for(const {x,z,y,normal} of signs){
    ray.set(new T.Vector3(x,y,z),new T.Vector3(...normal).negate().normalize());
    const hit=ray.intersectObjects(near.children,false)[0];
    assert.ok(hit && hit.distance<.15 && hit.distance>.01);
  }
  assert.ok(new T.Vector3(...signs[0].normal).dot(new T.Vector3(...signs[1].normal))<-.99);
});
