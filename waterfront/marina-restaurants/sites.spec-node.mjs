import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RESTAURANT_SITES, RESTAURANT_VIEWS } from './sites.mjs';
import { WATERFRONT_VIEWS } from '../sights/views.mjs';
import { pointInRing } from '../marina-landmarks/geometry.js';

const tileRoot=new URL('../../public/tiles/sf/',import.meta.url);
const files=['t-9_-1','t-9_-2'];
const buildings=files.flatMap(id=>JSON.parse(fs.readFileSync(new URL(id+'.collider.json',tileRoot))).buildings);
const roads=JSON.parse(fs.readFileSync(new URL('roads.json',tileRoot))).edges.filter(e=>e.name==='Chestnut St');
function distance(x,z,a,b) {
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const u=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
  return Math.hypot(x-a[0]-u*dx,z-a[1]-u*dz);
}
test('restaurant footprints present the photographed front toward Chestnut and leave the cameras outside',()=>{
  for(const s of RESTAURANT_SITES){
    const building=buildings.find(b=>b.id===s.building);
    assert.ok(building,s.name);
    const [a,b]=s.front.map(i=>building.footprint[i]);
    const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
    const streetDistance=Math.min(...roads.flatMap(e=>e.points.slice(1).map((p,i)=>distance(x,z,e.points[i],p))));
    assert.ok(streetDistance>5.5&&streetDistance<16,s.name+' street frontage '+streetDistance);
    assert.equal(pointInRing(s.eye[0],s.eye[2],building.footprint),false,s.name+' camera inside the walls');
    assert.equal(WATERFRONT_VIEWS[s.id],RESTAURANT_VIEWS[s.id]);
    assert.equal(WATERFRONT_VIEWS[s.id].start,'chestnut-shops');
  }
});
test('Bar Sweetpea uses the street building on its L-shaped parcel and Osterino retains its historical label',()=>{
  const darling=RESTAURANT_SITES.find(s=>s.id==='bar-darling');
  assert.equal(darling.building,'201006.0031128');
  assert.match(RESTAURANT_VIEWS.ristobar.name,/former/i);
});
