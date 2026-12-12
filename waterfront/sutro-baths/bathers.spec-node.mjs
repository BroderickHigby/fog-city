import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createLowSky } from '../low-sky.js';
import { lane } from './life.js';
import { addWater } from './water.js';
import { POOLS } from './site.mjs';

test('low graphics keeps pool reflections and wakes in step with weather changes',()=>{
  const scene=new T.Scene(), group=new T.Group(), sky=createLowSky(scene,{});
  const sun=scene.getObjectByProperty('isDirectionalLight',true);
  const hemi=scene.getObjectByProperty('isHemisphereLight',true);
  scene.add(group);
  sky.setWeather('clear');
  addWater(group,POOLS,true);
  const [water,wakes]=group.children;
  const {sunLight,skyLight,sunDir}=water.material.uniforms;
  assert.equal(wakes.material.uniforms.skyLight,skyLight);
  const clear=sunLight.value.clone();
  for(const weather of ['night','blue-hour','dusk','clear']) {
    sky.setWeather(weather);
    assert.deepEqual(sunDir.value,sun.position.clone().normalize());
    assert.deepEqual(sunLight.value,sun.color.clone().multiplyScalar(sun.intensity));
    assert.deepEqual(skyLight.value,hemi.color.clone().multiplyScalar(hemi.intensity));
    if(weather==='night') assert.ok(sunLight.value.g<clear.g*.25);
  }
});

test('bathers turn within their own pools without jumping or crossing the chutes',()=>{
  for(let i=0;i<18;i++) {
    const [a,b,c,d]=POOLS[i<12?0:i-11];
    const p=new T.Vector3(), old=new T.Vector3();
    let prior=lane(i,0,old);
    for(let tick=1;tick<=1400;tick++) {
      const heading=lane(i,tick/10,p);
      assert.ok(p.x>a+1 && p.x<c-1 && p.z>b+1 && p.z<d-1);
      assert.ok(p.distanceTo(old)<.13 && Math.cos(heading-prior)>.975);
      for(const slide of (i<12 ? [-31] : [34,-44])) assert.ok(Math.abs(p.z-slide)>1.5);
      old.copy(p);
      prior=heading;
    }
  }
});

test('seven tanks share a single water plane batch and moving bathers leave bounded wakes',()=>{
  const group=new T.Group();
  const update=addWater(group,POOLS,true);
  const [water,wakes]=group.children;
  assert.equal(water.geometry.index.count,7*6);
  assert.equal(water.geometry.attributes.position.getY(0),Math.fround(-.34));
  const swimmers=Array.from({length:18},()=>new T.Vector3());
  function advance(t) {
    swimmers.forEach((p,i)=>lane(i,t,p));
    update(t,null,swimmers);
  }
  advance(0);
  assert.ok(!wakes.visible);
  advance(.1);
  assert.ok(wakes.visible);
  assert.equal(wakes.geometry.instanceCount,18);
  advance(.1);
  assert.ok(!wakes.visible);
});
