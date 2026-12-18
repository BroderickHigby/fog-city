import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {greenVisit,greenMoment,LAWN_SPOTS} from './green-social.mjs';
import {makeMarinaTrail} from './alignment.mjs';
import {prepareWorld} from '../world.mjs';
import {solidAt} from '../promenade/places.mjs';
import {meshGroundHeight,pointInPolygon} from '../../src/sim/world.ts';
import {propsFromStreetDetail,propsNear} from '../../src/sim/props.ts';
import surfaces from '../landscape/surfaces.json' with {type:'json'};

const casual=['adult-1','adult-2','adult-3','adult-4','adult-5','adult-6'];
const athletic=['runner-1','runner-2','runner-3','runner-4'];
const visit=(seed=117,number=1)=>greenVisit(seed,number,casual,athletic);
const meadow=surfaces.find(s=>s.id==='marina').areas.find(a=>a.kind==='meadow').ring;
const data=file=>readFileSync(new URL('../../public/tiles/sf/'+file,import.meta.url));
const json=file=>JSON.parse(data(file));
const {world,route,roads}=prepareWorld(data('world.colliders.bin'),json('roads.json'),json('boundary.json'));
world.props=propsFromStreetDetail({furniture:json('street-furniture.json'),trees:json('street-trees.json'),signs:json('street-signs.json')});
const trail=makeMarinaTrail(route,roads);

test('Marina lawn visits are reproducible, with new arrangements and six unique adults',()=>{
  for(const seed of [1,117,827,4294967295]){
    const first=visit(seed);
    assert.deepEqual(first,visit(seed));
    assert.notDeepEqual(first.map(g=>[g.x,g.z,g.actors]),visit(seed,2).map(g=>[g.x,g.z,g.actors]));
    assert.equal(new Set(first.flatMap(g=>g.actors.map(a=>a.model))).size,6);
    assert.equal(first.filter(g=>g.paired).length,2);
    assert.equal(new Set(first.map(g=>g.start)).size,4);
  }
});

test('reserved circles cover turf, clear the native props, bench, truck, waterfront and running path',()=>{
  for(const [x,z] of LAWN_SPOTS){
    for(let r=0;r<=6;r+=.5)for(let n=0;n<24;n++){
      const px=x+r*Math.cos(n*Math.PI/12),pz=z+r*Math.sin(n*Math.PI/12);
      assert.ok(pointInPolygon(px,pz,meadow) && !solidAt(world,px,pz,.35));
      assert.ok(Number.isFinite(meshGroundHeight(world,px,pz)));
      assert.ok(Math.hypot(px+4263,pz+1183)>6,'permanent warmup area');
      assert.ok(Math.hypot(px+4278.93,pz+1183.05)>4,'coffee truck');
      assert.ok(!propsNear(world,px,pz,3).some(p=>Math.hypot(px-p.x,pz-p.z)<p.r+.4));
    }
    for(let s=0;s<trail.length;s+=1){const p=trail.at(s);assert.ok(Math.hypot(p.x-x,p.z-z)>9);}
  }
});

test('partners approach reciprocally, ease out of contact and walk away; every group has downtime',()=>{
  const expected={laugh:1.20,hug:.47,kiss:.34};
  for(const group of visit()){
    if(group.paired)group.kissDistance=.27+.07*group.id;
    const reached=new Set(),old=[];let walking=false,resting=false;
    for(let tick=0;tick<6600;tick++){
      const now=group.actors.map((_,i)=>greenMoment(group,tick/60,i));
      for(const [i,w] of now.entries()){
        if(old[i]){
          assert.ok(Math.hypot(w.x-old[i].x,w.z-old[i].z)<.026,'continuous, human-paced travel');
          if(group.paired&&w.activity===old[i].activity&&['laugh','hug','kiss'].includes(w.activity))
            assert.ok(Math.hypot(w.x-old[i].x,w.z-old[i].z)<1e-6,'feet stay planted during contact');
          const turn=Math.atan2(Math.sin(w.heading-old[i].heading),Math.cos(w.heading-old[i].heading));
          assert.ok(Math.abs(turn)<.07,'turn into and out of a parked pose');
        }
        assert.ok(Math.hypot(w.x-group.x,w.z-group.z)<6);
        if(w.activity==='walk'&&w.speed>.8)walking=true;
        if(w.activity==='idle'&&w.intensity===0)resting=true;
        if(w.intensity>.99)reached.add(w.activity);
        old[i]=w;
      }
      if(group.paired&&now[0].intensity>.999){
        const [a,b]=now,d=Math.hypot(b.x-a.x,b.z-a.z);
        assert.equal(a.activity,b.activity);
        const gap=a.activity==='kiss' ? group.kissDistance : expected[a.activity];
        assert.ok(Math.abs(d-gap)<.003);
        for(const [speaker,listener] of [[a,b],[b,a]])
          assert.ok((Math.sin(speaker.heading)*(listener.x-speaker.x)-Math.cos(speaker.heading)*(listener.z-speaker.z))/d>.999);
      }
    }
    assert.deepEqual(reached,new Set(group.activities));
    assert.ok(walking&&resting);
  }
});

test('a missing reciprocal pose keeps both adults at talking distance and allows departure',()=>{
  const group=visit().find(g=>g.paired), held=new Set();
  let departed=false;
  for(let i=0;i<5400;i++){
    const t=i/60,natural=greenMoment(group,t,0),a=greenMoment(group,t,0,()=>false),b=greenMoment(group,t,1,()=>false);
    if(natural.intensity>.99){
      held.add(natural.activity);assert.equal(a.activity,'idle');assert.equal(b.activity,'idle');
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=1.30);
    }
    if(a.activity==='walk' && a.speed>1)departed=true;
  }
  assert.equal(held.size,3);assert.ok(departed);
});
