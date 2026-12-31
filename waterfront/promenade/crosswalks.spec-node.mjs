import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareWorld,prepareStreetDetail} from '../world.mjs';
import {makeCurbs} from '../curbs.mjs';
import {trimJunctionCurbs} from '../embarcadero/curbs.mjs';
import {makeIntersections} from '../intersections.mjs';
import {spawnCab,DT} from '../journey.mjs';
import {signalAspect} from '../../src/sim/traffic-signals.ts';
import {propIndex,propsFromStreetDetail} from '../../src/sim/props.ts';
import {makePath,projectOnPath} from '../../src/sim/roads.ts';
import {roadHalfWidth} from '../../src/render/roads.ts';
import {solidAt} from './places.mjs';
import {createCrosswalks,pedestrianSpeedLimit,willReachWalker} from './crosswalks.mjs';

const read=f=>readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(read(f));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads.json'),json('boundary.json'));
const {markings,furniture,signs}=prepareStreetDetail({markings:json('street-markings.json'),furniture:json('street-furniture.json'),signs:json('street-signs.json')});
world.props=propsFromStreetDetail({furniture,signs,trees:json('street-trees.json')});
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const intersections=makeIntersections(roads,json('signals.json'),markings,furniture);
const build=low=>createCrosswalks({world,route,curbs,markings,intersections,low});

test('the Sacramento mast base clears both the Drumm traffic lane and the adjacent walking route',()=>{
  const pole=propIndex(world).byId.get('sig:n24574000:c4970000:far');
  assert.ok(pole);
  function distanceFromPole(points){
    const path=makePath(points.map(p=>p[0]),points.map(p=>p[1]));
    return projectOnPath(path,pole.x,pole.z).dist-pole.r;
  }
  const street=roads.edges.find(e=>e.id==='c4971000');
  assert.ok(distanceFromPole(street.points)>roadHalfWidth(street));
  const walk=json('sidewalks.json');
  const nodes=new Map(walk.nodes.map(n=>[n.id,[n.x,n.z]]));
  const edge=walk.edges.find(e=>e.id==='c4971000.R');
  assert.ok(distanceFromPole([nodes.get(edge.a),...(edge.points??[]),nodes.get(edge.b)])>.6);
});

test('after a restart nobody goes on with the fall from before',()=>{
  const service=build(false),w=service.people[0];
  w.fall={kind:'hit',phase:'lie',t:1};
  service.reset();
  assert.equal(w.fall,null);
});

test('a walker the cab nudged aside, now waiting for it to pass, is not one it waits for: else each waits for the other',()=>{
  const service=build(false),site=service.sites[0],w=service.people.find(p=>p.site===site),{lip:from}=w.path[w.direction],{lip:to}=w.path[1-w.direction];
  const cab=spawnCab(world,route,site.s-10);
  Object.assign(w,{x:(from.x+to.x)/2,z:(from.z+to.z)/2,phase:'crossing'});
  w.fall={kind:'aside',phase:'aside',t:0}; service.step(cab,[],0);
  assert.ok(service.crossing.includes(w),'stepping aside off the paint, the cab still waits');
  w.fall.phase='wait'; service.step(cab,[],1);
  assert.ok(!service.crossing.some(p=>Math.hypot(p.x-w.x,p.z-w.z)<.5),'standing aside waiting for the cab: nothing of her on the list the cab waits for');
  assert.equal(service.aside.length,1,'but she is a place where somebody stands');
  // (a car of the other traffic coming at her, from any side: it stops short of her)
  const towards=(a)=>({x:w.x-Math.sin(a)*8,z:w.z+Math.cos(a)*8,heading:a,speed:12});
  for(const a of [0,Math.PI/2,Math.PI,-Math.PI/2])assert.ok(pedestrianSpeedLimit(towards(a),service.aside,15)<5,'the other traffic stops for her');
  w.fall.phase='back'; service.step(cab,[],2);
  assert.ok(service.crossing.includes(w)&&!service.aside.length,'stepping back onto the paint, the cab waits again');
  w.fall={kind:'hit',phase:'lie',t:1}; service.step(cab,[],3);
  assert.ok(service.crossing.includes(w),'nobody drives on over a person lying on the crossing');
});

test('a retreating crosswalk walker plants and turns before taking a running step toward the curb',()=>{
  const service=build(false), w=service.people[0];
  const {lip:near}=w.path[w.direction], {lip:far}=w.path[1-w.direction];
  const dx=far.x-near.x,dz=far.z-near.z, length=Math.hypot(dx,dz);
  Object.assign(w,{x:near.x+dx*3/length,z:near.z+dz*3/length,phase:'crossing',evasion:'retreat',heading:Math.atan2(dx,-dz),v:w.pace});
  const car={x:near.x+80,z:near.z+80,heading:0,speed:0};
  let turnSteps=0,runningSteps=0;
  for(let tick=0;tick<180&&w.phase==='crossing';tick++){
    const x=w.x,z=w.z,h=w.heading;
    service.step(car,[],tick);
    const yaw=Math.abs(Math.atan2(Math.sin(w.heading-h),Math.cos(w.heading-h)));
    assert.ok(yaw<=9*DT+1e-8,'no single-frame reversal');
    if(x===w.x&&z===w.z&&yaw>.01){turnSteps++;assert.equal(w.v,0);}
    if(w.v>=2.4){
      const delta=Math.hypot(w.x-x,w.z-z);
      const forward=(Math.sin(w.heading)*(w.x-x)-Math.cos(w.heading)*(w.z-z))/delta;
      assert.ok(forward>.95,'running stride must point along the retreat');
      runningSteps++;
    }
  }
  assert.ok(turnSteps>10&&runningSteps>10);
  assert.equal(w.phase,'wait');
});


test('travelers cross painted bands between real sidewalks during a red road signal, then walk back',()=>{
  const service=build(false);
  assert.ok(service.sites.length>=3);
  assert.deepEqual(build(true).people,service.people,'graphics quality cannot change the crossing paths or their timing');
  assert.equal(new Set(service.people.map(w=>w.id)).size,service.people.length);
  for(const site of service.sites){
    const walkers=service.people.filter(w=>w.site===site);
    const cameraCab=spawnCab(world,route,site.s-44);
    const starts=walkers.map(w=>[w.x,w.z]);
    let departures=0;
    for(let tick=0;tick<60*245;tick++){
      const previous=walkers.map(w=>({x:w.x,z:w.z,phase:w.phase}));
      service.step(cameraCab,[],tick);
      walkers.forEach((w,i)=>{
        assert.ok(Math.hypot(w.x-previous[i].x,w.z-previous[i].z)<=w.pace*DT+1e-6);
        if(w.phase==='crossing'&&previous[i].phase==='wait')departures++;
        if(w.phase==='crossing')assert.equal(signalAspect(intersections.controls,site.node,site.edge,tick),'red');
        if(tick%60===0)assert.equal(solidAt(world,w.x,w.z,.26),false);
      });
    }
    assert.ok(departures>=walkers.length*2,site.node+' does not strand its walkers');
    assert.ok(walkers.every(w=>w.completed>=2&&w.waitTicks>0));
    service.reset();
    assert.deepEqual(walkers.map(w=>[w.x,w.z]),starts);
  }
});

test('in a race nobody steps off the curb; a person already on the street walks on, and after the race people cross again',()=>{
  const service=build(false),site=service.sites[0],walkers=service.people.filter(w=>w.site===site);
  const watching=spawnCab(world,route,site.s-44);
  const w=walkers[0],{lip:from}=w.path[w.direction],{lip:to}=w.path[1-w.direction];
  Object.assign(w,{x:(from.x+to.x)/2,z:(from.z+to.z)/2,phase:'crossing',heading:Math.atan2(to.x-from.x,from.z-to.z)});
  let departures=0;
  function run(start,end,closed){
    for(let tick=start;tick<end;tick++){
      const phases=walkers.map(p=>p.phase);
      service.step(watching,[],tick,closed);
      walkers.forEach((p,i)=>{if(p.phase==='crossing'&&phases[i]==='wait')departures++;});
    }
  }
  run(0,60*245,true);
  assert.equal(departures,0);
  assert.equal(w.completed,1);
  assert.ok(walkers.every(p=>p.phase==='wait'));
  run(60*245,60*420,false);
  assert.ok(departures>=walkers.length);
});

test('a stopped vehicle occupying the paint holds the walker until the way and signal are clear',()=>{
  const service=build(false),w=service.people[0],from=w.path[w.direction],to=w.path[1-w.direction];
  const stopped=spawnCab(world,route,w.site.s);
  stopped.x=(from.lip.x+to.lip.x)/2;stopped.z=(from.lip.z+to.lip.z)/2;
  const watching=spawnCab(world,route,w.site.s-36);
  Object.assign(w,{x:from.lip.x,z:from.lip.z,phase:'wait',timer:0});
  for(let tick=0;tick<60*90;tick++)service.step(watching,[{active:true,state:stopped}],tick);
  assert.equal(w.phase,'wait');assert.equal(w.completed,0);
  for(let tick=60*90;tick<60*175;tick++)service.step(watching,[],tick);
  assert.ok(w.completed>=1);
});

test('a walker and a fast car check their future footprints rather than their starting distance',()=>{
  const walker={x:-4,z:0},end={x:4,z:0};
  assert.ok(willReachWalker(walker,end,{x:0,z:32,heading:0,speed:12},1.4));
  assert.equal(willReachWalker(walker,end,{x:0,z:-32,heading:0,speed:12},1.4),false);
  assert.equal(willReachWalker(walker,end,{x:0,z:12,heading:0,speed:0},1.4),false);
});

test('a driver brakes for a person moving into its lane and releases after the person has passed',()=>{
  const car={x:0,z:0,heading:0,speed:10},w={x:-2.5,z:-11,heading:Math.PI/2,pace:1.4};
  const limit=pedestrianSpeedLimit(car,[w],15);
  assert.ok(limit<7&&limit>0);
  assert.equal(pedestrianSpeedLimit(car,[{...w,x:2.6}],15),15);
  assert.equal(pedestrianSpeedLimit(car,[{...w,z:10}],15),15);
  assert.equal(pedestrianSpeedLimit(car,[{...w,x:0,z:-3}],15),0);
});

test('a body with no heading is only a place: it stops a car that drives at it, and none that passes a person on the sidewalk',()=>{
  // (waterfront/missions/chase/cars.js asks with such bodies: every person within 22 m stopped the cars that hunt the player)
  const car={x:0,z:0,heading:0,speed:20};
  for(const w of [{x:4,z:-20,r:.3},{x:-4,z:-8,r:.3},{x:2.4,z:-3,r:.3}])assert.equal(pedestrianSpeedLimit(car,[w],25),25);
  assert.ok(pedestrianSpeedLimit(car,[{x:.5,z:-20,r:.3}],25)<10);
});
