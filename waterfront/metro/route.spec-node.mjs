import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {metroRoute, railPoint, initialService, advanceTrain, vehicleClearance} from './route.mjs';

const data=JSON.parse(readFileSync(new URL('../../public/tiles/sf/muni.json',import.meta.url)));
const route=metroRoute(data);
test('the N Judah uses its mapped surface corridor and serves four stations with a dwell',()=>{
  assert(route.path.len>1800 && route.path.len<2400);
  assert.deepEqual(route.stops.slice(1).map(s=>s.name),['Folsom','Brannan','2nd & King','4th & King']);
  const train=initialService(route)[0],served=new Set();
  let turned=false;
  for(let i=0;i<600*60;i++){
    const before={...train};
    advanceTrain(train,route,1/60);
    assert(Math.abs(train.s-before.s)<.23);
    if(before.dwell>0) assert.equal(before.s,train.s);
    if(before.direction!==train.direction){
      const a=railPoint(route.path,train.s,before.direction),b=railPoint(route.path,train.s,train.direction);
      assert(Math.hypot(a.x-b.x,a.z-b.z)<.001);
      turned=true;
    }
    served.add(train.last);
  }
  assert(turned);
  assert.equal(served.size,route.stops.length);
});
test('trains protect a taxi ahead and use distinct track centres on the open line',()=>{
  const train=initialService(route)[0],p=railPoint(route.path,train.s+32,1);
  const oncoming=railPoint(route.path,train.s+32,-1);
  assert(Math.hypot(p.x-oncoming.x,p.z-oncoming.z)>3.6);
  assert(vehicleClearance(train,route,p,[])<16);
  assert.equal(vehicleClearance(train,route,oncoming,[]),Infinity);
});
