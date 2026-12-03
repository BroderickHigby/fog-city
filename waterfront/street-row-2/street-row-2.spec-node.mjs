// Checks for street repair row 2, the F line Ferry Building platform:
//   LC_ALL=C node --test waterfront/street-row-2/street-row-2.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareWorld,prepareStreetDetail} from '../world.mjs';
import {propsFromStreetDetail,propIndex} from '../../src/sim/props.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {LAYOUT,SPEC} from '../streetcar/layout.mjs';
import {buildAlignment,pathAt,frameLocal} from '../streetcar/alignment.mjs';
import * as T from 'three';
import {SITE,canopySegments,roofProfile,roofHeight,columnAs,segmentSpan,platformContact,platformTop,rampFactor} from './site.mjs';
import {buildPlatformGeometry,buildCanopyGeometry,addStreetRow2} from './index.js';

const read=f=>fs.readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const file=n=>JSON.parse(read(n+'.json'));
const {world,roads}=prepareWorld(read('world.colliders.bin'),file('roads'),file('boundary'));
const {furniture,signs}=prepareStreetDetail({furniture:file('street-furniture'),markings:file('street-markings'),signs:file('street-signs')});
const trees=file('street-trees');
world.props=propsFromStreetDetail({furniture,trees,signs});propIndex(world);
const muni=file('muni');
const ground=(x,z)=>meshGroundHeight(world,x,z);
const al=buildAlignment(roads,muni,ground);
const A0=SITE.a0-SITE.ramp,A1=SITE.a1+SITE.ramp;

test('the platform stands at SFMTA stop s7283, west of the southbound track', () => {
  const s=al.stops.south.source.find(x=>x.id==='s7283');
  assert.ok(s,'stop s7283 is in muni.json');
  assert.ok(s.a>SITE.a0&&s.a<SITE.a1,`stop at a=${s.a.toFixed(1)} lies along the platform`);
  assert.ok(s.d<SITE.inner&&s.d>SITE.outer-1,`stop offset ${s.d.toFixed(2)} lies on the platform`);
  assert.ok(Math.abs(SITE.flag.a-s.a)<1.5,'the stop flag stands at the stop point');
  assert.ok(SITE.inner<LAYOUT.sb-SPEC.car.width/2-.1,'kerb is clear of the car body');
});

test('every car body stays clear of the kerb on both legs, crossovers included', () => {
  const L=SPEC.car.length/2,W=SPEC.car.width/2,tc=SPEC.car.truckCentres/2;
  let closest=Infinity;
  for(const leg of Object.values(al.legs)){
    const path=leg.path;
    for(let s=tc;s<=path.length-tc;s+=.25){
      const f=pathAt(path,s+tc),r=pathAt(path,s-tc),cx=(f.x+r.x)/2,cz=(f.z+r.z)/2;
      let ux=f.x-r.x,uz=f.z-r.z;const l=Math.hypot(ux,uz);ux/=l;uz/=l;
      for(const [ea,ed] of [[L,W],[L,-W],[-L,W],[-L,-W],[0,W],[0,-W]]){
        const x=cx+ux*ea-uz*ed,z=cz+uz*ea+ux*ed,{a,d}=frameLocal(al.ref,x,z,f.a);
        if(a<A0||a>A1)continue;
        closest=Math.min(closest,d-SITE.inner);
      }
    }
  }
  assert.ok(closest>.1,`closest car corner ${closest.toFixed(3)} m east of the kerb`);
});

test('canopy segments are contiguous and the overhead pole passes through a joint', () => {
  const segs=canopySegments(),C=SITE.canopy;
  assert.ok(segs.length>=12&&segs.length<=16);
  assert.ok(Math.abs(segs[0].a0-C.a0)<.2&&Math.abs(segs.at(-1).a1-C.a1)<.2);
  for(let i=1;i<segs.length;i++){const gap=segs[i].a0-segs[i-1].a1;assert.ok(gap>.05&&gap<.6,`joint ${i} is ${gap.toFixed(2)} m`);}
  for(const pole of al.poles){
    if(pole.a<C.a0-.5||pole.a>C.a1+.5)continue;
    for(const s of segs)assert.ok(pole.a<s.a0-.15||pole.a>s.a1+.15,`pole at a=${pole.a} clears segment ${s.a0.toFixed(1)}-${s.a1.toFixed(1)}`);
    for(const a of columnAs(segs))assert.ok(Math.hypot(a-pole.a,C.column-pole.d)>.6,'no column against a pole');
  }
  // About 7 round columns, one on every second segment, and both medallions hang on a column.
  const cols=columnAs(segs);
  assert.ok(cols.length>=6&&cols.length<=8,`${cols.length} columns`);
  for(const k of SITE.medallions)assert.equal(k%2,0,`medallion segment ${k} carries a column`);
  // Rounded ends: the track-edge row of an end segment starts at the end centre; the centre row reaches the end.
  const R=(C.track-C.back)/2;
  assert.ok(Math.abs(segmentSpan(segs[0],C.track)[0]-(C.a0+R))<.01);
  assert.ok(segmentSpan(segs[0],(C.track+C.back)/2)[0]-C.a0<C.joint/2+.01);
});

test('the roof is a barrel vault behind the kerb line: crown on the centre line, both eaves low', () => {
  const C=SITE.canopy,mid=(C.track+C.back)/2,R=(C.track-C.back)/2;
  assert.ok(C.track<=SITE.inner,'no roof over the car path');
  assert.ok(roofProfile(mid)>roofProfile(C.track)+1&&roofProfile(mid)>roofProfile(C.back)+1,'crown above both eaves');
  assert.ok(roofProfile(C.track)>=2.8&&roofProfile(C.back)>=2.8,'eaves at 2.8 m or more');
  assert.ok(Math.abs(roofProfile(C.track)-roofProfile(C.back))<1e-9,'symmetric vault');
  // Half-dome ends: the roof falls to the eave height at the very end on the centre line.
  assert.ok(Math.abs(roofHeight(C.a0,mid)-C.hEave)<1e-9&&Math.abs(roofHeight(C.a1,mid)-C.hEave)<1e-9);
  assert.ok(Math.abs(roofHeight(C.a0+R,mid)-C.hCrown)<1e-9);
});

test('cars hit the columns and benches; night lights the deck; dispose restores the streetcar API', () => {
  const base=[{x:0,z:0,r:.16,person:false}];
  const sc={alignment:al,contact:()=>0,nearby:()=>[...base],setWeather(){}};
  const {contact,nearby,setWeather}=sc;
  const scene=new T.Scene(),row=addStreetRow2(scene,{streetcars:sc,ground,params:new URLSearchParams()});
  assert.ok(row);
  for(const a of columnAs()){
    const p=al.frameWorld(a,SITE.canopy.column),hit=sc.nearby({x:p.x,z:p.z});
    assert.ok(hit.some(c=>Math.hypot(c.x-p.x,c.z-p.z)<.01&&c.r>=.2&&c.person===false),`a column circle at a=${a.toFixed(1)}`);
  }
  const b=SITE.benches[0],bp=al.frameWorld(b.a,b.d);
  assert.ok(sc.nearby({x:bp.x,z:bp.z}).some(c=>Math.hypot(c.x-bp.x,c.z-bp.z)<.01&&c.r>=.45),'a bench circle');
  assert.equal(sc.nearby({x:5000,z:5000}).length,1,'nothing added far away');
  const pool=row.group.getObjectByName('row2-light-pool'),bar=row.group.getObjectByName('row2-canopy-lights');
  assert.equal(pool.visible,false);
  sc.setWeather('dusk');assert.equal(pool.visible,true);assert.equal(bar.material.emissiveIntensity,4);
  sc.setWeather('clear');assert.equal(pool.visible,false);assert.equal(bar.material.emissiveIntensity,.4);
  row.dispose();
  assert.equal(sc.contact,contact);assert.equal(sc.nearby,nearby);assert.equal(sc.setWeather,setWeather);
});

test('contact: level on the platform, ramps at the ends, nothing on the track or the plaza', () => {
  const at=(a,d)=>{const p=al.frameWorld(a,d);return platformContact(al,p.x,p.z);};
  assert.equal(at(176,-18.5),SITE.height);
  assert.equal(at(176,LAYOUT.sb),0);
  assert.equal(at(176,LAYOUT.nb),0);
  assert.equal(at(176,SITE.outer-1),0);
  assert.equal(at(LAYOUT.terminals.south.a,LAYOUT.nb),0,'the terminal car stands off the platform');
  const half=at(SITE.a0-SITE.ramp/2,-18.5);
  assert.ok(half>SITE.height*.4&&half<SITE.height*.6,`half-way up the ramp: ${half}`);
  assert.equal(at(SITE.a0-SITE.ramp-.1,-18.5),0);
  for(let a=A0;a<=A1;a+=.5)assert.ok(rampFactor(a)>=0&&rampFactor(a)<=1);
});

test('no street tree, sign or furniture stands on the platform', () => {
  const hits=[];
  for(const p of world.props){
    const x=p.x??p[1],z=p.z??p[2];
    if(typeof x!=='number'||typeof z!=='number')continue;
    const mid=al.frameWorld((SITE.a0+SITE.a1)/2,(SITE.inner+SITE.outer)/2);
    if(Math.hypot(x-mid.x,z-mid.z)>40)continue;
    const {a,d}=frameLocal(al.ref,x,z,(SITE.a0+SITE.a1)/2);
    if(a>A0-.3&&a<A1+.3&&d<SITE.inner+.3&&d>SITE.outer-.3)hits.push(p.id??JSON.stringify(p).slice(0,60));
  }
  assert.deepEqual(hits,[]);
});

test('geometry is finite, sits on the slab and stays small', () => {
  const platform=buildPlatformGeometry(al,ground),canopy=buildCanopyGeometry(al);
  for(const b of [platform,canopy])assert.ok(b.p.every(Number.isFinite));
  const tris=(platform.p.length+canopy.p.length)/9;
  assert.ok(tris<20000,`${tris} triangles`);
  const y=platformTop(al,176,-18.5),slab=al.railTop(176,-18.5)-(SPEC.railLift-SPEC.slabLift);
  assert.ok(Math.abs(y-slab-SITE.height)<1e-9);
  assert.ok(Math.abs(y-ground(al.frameWorld(176,-18.5).x,al.frameWorld(176,-18.5).z)-SITE.height-SPEC.slabLift)<.15,'platform follows the drawn ground');
});
