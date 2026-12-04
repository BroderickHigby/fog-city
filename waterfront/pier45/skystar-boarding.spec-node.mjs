import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Box3} from 'three';
import {addSkyStarBoarding,boardingWorld} from './skystar-boarding.js';
import {WHEEL} from './wharf-wheels.js';
const ground=(x,z)=>3.45+.005*(x-WHEEL.x)+.01*(z-WHEEL.z);
const model=addSkyStarBoarding(new Scene(),ground);
const top=(u,v)=>model.footHeight(...boardingWorld(u,v));
const clear=(u,v)=>{
  const [x,z]=boardingWorld(u,v);
  return model.nearby({x,z}).every(c=>Math.hypot(x-c.x,z-c.z)>c.r+.30);
};
test('both public boarding routes join the same level platform, clear of perimeter props',()=>{
  assert.ok(Math.abs(top(-10.8,10.92)-(ground(...boardingWorld(-12.06,10.92))+.24))<1e-7);
  let last=top(-10.8,10.92);
  for(let v=10.8;v>=-.2;v-=.16){
    const y=top(-10.8,v);
    assert.ok(y>=last-1e-6 && y-last<.03);assert.ok(clear(-10.8,v));last=y;
  }
  for(let u=-10.85;u<=-7.8;u+=.1){assert.ok(Math.abs(top(u,0)-top(0,5))<1e-8);assert.ok(clear(u,0));}
  assert.ok(clear(0,10.5));assert.ok(clear(0,5));
  assert.ok(Math.abs(top(0,11.25)-top(0,5))>.20);assert.equal(top(0,12.12),null);
  assert.equal(top(-15,7),null);assert.equal(top(12,8),null);assert.equal(model.footHeight(0,0),null);
});
test('the measured canopy, lettering and public deck retain their shape across the distance switch',()=>{
  const close=model.group.getObjectByName('Boarding platform close'),far=model.group.getObjectByName('Boarding platform distant');
  const count=g=>g.children.reduce((n,o)=>n+o.geometry.getAttribute('position').count/3,0);
  assert.ok(count(far)<.55*count(close));assert.equal(close.children.length,3);assert.equal(far.children.length,3);
  for(const name of ['Glazed fan canopy','SKYTIDE channel letters']){
    const a=new Box3().setFromObject(close.getObjectByName(name));
    const b=new Box3().setFromObject(far.getObjectByName(name));
    assert.ok(a.min.distanceTo(b.min)<.10 && a.max.distanceTo(b.max)<.10);
  }
  for(const [d,v] of [[10,true],[140,true],[170,false],[155,false],[145,true]]){
    model.update({x:WHEEL.x+d,y:4,z:WHEEL.z});assert.equal(close.visible,v);assert.equal(far.visible,!v);
  }
  assert.ok(!clear(14.96,3.66) && !clear(-17.6,-5.92));
  assert.ok(clear(4,-9));assert.deepEqual(model.nearby({x:0,z:0}),[]);
});
