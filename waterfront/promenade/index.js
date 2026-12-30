// The lived-in waterfront: people on the real sidewalks the drive passes, the fare's passenger
// waiting at the curb, and a few pedestrian-scale details. Owns only waterfront/promenade/.
//
//   import {createPromenade} from './promenade/index.js';
//   const promenade=await createPromenade(scene,{route,world,curbs,assetRoot:CITY_ASSET_ROOT,roadside:street});
//   each frame, after the cab's fixed steps:  promenade.update(car,dt,fare,fareTarget(fare),camera);
//   on teardown: promenade.dispose();
//
// Options: route, world, curbs (as main.js makes them); assetRoot ('/' in dev, '/city-assets/'
// standalone); roadside (optional: anything with nearby({x,z}), e.g. createRoadside's result, so
// people step around its lamps and palms too; the world's street props are always avoided);
// density (default 1); low (phones: without the extra people of places.mjs `busy`; ?busy=0 too, for a comparison); lively (default true: the fare's rider waves hard, runs, jumps in and hops out,
// lively-fares/pace.mjs; false: the plain rider).
// knocks (optional: knockables/knocks.mjs): with it the market stalls come apart when a car hits them.
// robots (optional: robot-uprising/crowd-robots.js): people it has taken are drawn as its robots.
// state (optional): the crowd that promenadeCrowdSteps(the same options) has made, a step at a time (the game's start behind the menu).
// update(): camera is optional (without it, the cab's heading stands in for the view).
// The fare's passenger replaces the marker's capsule rider (createMarkers(scene,ground,!promenade)
// hides it). Gate the pickup on them: updateFare(...,promenade.passenger()?.state==='boarded'), or
// hold a driver while holdCab() is true.
// No network use beyond loading the shipped models from assetRoot; no clock; no Math.random.
import streetActs from '../park-life/street-acts.json' with {type:'json'};
import {crowdSteps,stepCrowd,crowdDigest,noticeHorn,localHail,streetHail,clearHail,resetPassenger,DT} from './crowd.mjs';
import {AREAS,STRIP_WIDTH,makeFrame,framePoint} from './places.mjs';
import {createPromenadeView} from './view.js';
import {runSteps} from '../air-perf/steps.mjs';
export {loadPromenadeAssets} from './view.js';

/** Ticks a long frame may catch up; past that the crowd simply runs slow for a moment. */
const MAX_TICKS=8;

function roadsideCircles(route,roadside,areas){
  if(!roadside||typeof roadside.nearby!=='function')return [];
  const out=[],p={};
  for(const area of areas)for(const side of area.sides){
    const f=makeFrame(route,area.s[0],area.s[1],side);
    for(let s=f.s0;s<=f.s1;s+=14){
      framePoint(f,s,STRIP_WIDTH/2,p);
      for(const c of roadside.nearby({x:p.x,z:p.z}))if(!c.body&&!c.person&&Number.isFinite(c.r))out.push({x:c.x,z:c.z,r:c.r,kind:'fixture'});
    }
  }
  return out;
}

/** The people and their walks (crowd.mjs) from createPromenade's options, in steps (air-perf/steps.mjs). It reads the world as it is now. */
export function* promenadeCrowdSteps({route,world,curbs,roadside=null,doorMove=null,riderReady,density=1,low=false,traffic=[],onRoad=null,standing,curbTop,apronHeight,deckHeight,areas=AREAS,lively=true,tumble=!/[?&]tumble=0/.test(globalThis.location?.search??'')}){
  const busy=!low&&!/[?&]busy=0/.test(globalThis.location?.search??'');
  // (people walk round the street acts of park-life, which a phone does not have)
  const acts=busy?streetActs.map(({x,z,radius})=>({x,z,r:radius*.92,kind:'act'})):[];
  const stalls=busy?streetActs.filter(a=>a.activity==='market-stand'):[];
  const circles=roadsideCircles(route,roadside,areas);
  yield;
  return yield* crowdSteps(route,world,curbs,{stalls,obstacles:[...circles,...acts],areas,doorMove,riderReady,density,traffic,onRoad,standing,curbTop,apronHeight,deckHeight,lively,busy,tumble});
}

export async function createPromenade(scene,options={}){
  const {route,world,curbs,assetRoot='/',low=false,initialFocus,assets,areas=AREAS,knocks=null,robots=null}=options;
  if(!scene||!route||!world||!curbs)throw TypeError('createPromenade needs scene, route, world and curbs');
  const state=options.state??runSteps(promenadeCrowdSteps(options));
  const view=await createPromenadeView(scene,state,{assetRoot,low,initialFocus,assets,knocks,robots});
  let carry=0,disposed=false,walker=null;
  return {
    group:view.group,
    step(car,fare,doorFraction,boardPoint,otherPeople,player){
      walker=player;
      stepCrowd(state,car,fare,doorFraction,boardPoint,otherPeople,player);
    },
    /** `rehearsing`: the menu shows: make the bodies of the people round the cab, one a frame, before the drive needs them. */
    draw(car,dt,camera,otherPeople,rehearsing=false){view.render(car,dt,camera,otherPeople,walker,rehearsing);},
    streetHail(car,canStop){return streetHail(state,car,canStop);},
    clearHail(){clearHail(state);},
    resetRide(){carry=0;walker=null;resetPassenger(state);},
    /** Advance the crowd to the cab's latest state and draw it. `target` is fareTarget(fare). */
    update(car,dt,fare=null,target=null,camera=null,doorFraction=1,boardPoint,otherPeople){
      if(disposed||!car)return;
      carry=Math.min(carry+Math.max(0,dt||0),MAX_TICKS*DT);
      while(carry>=DT){stepCrowd(state,car,fare,doorFraction,boardPoint,otherPeople);carry-=DT;}
      view.render(car,dt||0,camera,otherPeople);
    },
    /**
     * True while the fare's passenger is walking to the stopped cab or getting in. A driver (the
     * ride-along tour) should hold the brake until it is false, as a cab waits for its fare.
     */
    holdCab(){const p=state.passenger;return !!p&&(p.state==='approaching'||p.state==='boarding'||p.state==='exiting');},
    /** The fare's car changed: how a passenger gets in and out of this one (vehicle.js cab.doorMove). */
    setDoorMove(move){state.doorMove=move??null;},
    /** What the passenger is doing: waiting, hailing, approaching, boarding, boarded, alighting, walking-off, leaving, gone. */
    passenger(){
      const p=state.passenger;
      if(!p)return null;
      const t=p.state==='boarding'?p.boardT:p.state==='exiting'?p.exitT:null;
      return {id:p.id,tripId:p.tripId,state:p.state,entryMode:state.doorMove?'door-in':'board',exitMode:state.doorMove?'door-out':'alight',x:p.x,z:p.z,visible:p.visible,t,y:t===null?undefined:state.surface(p.x,p.z,p.base)};
    },
    /** The groups that hold the near bodies (to compile a look for them ahead of its use). */
    bodyGroups:view.bodyGroups,
    visiblePeople(){return view.visiblePeople();},
    localHail(car,canStop,guided=false){return localHail(state,car,canStop,guided);},
    /** A loud thing at (x, z), such as a strike in a street event: people within `radius` turn to it (thrills.mjs). */
    loud(event){(state.louds??=[]).push(event);},
    horn(car){noticeHorn(state,car);view.horn();},
    info(){
      return {people:state.people.length,tick:state.tick,...view.stats,...state.stats,passenger:state.passenger?.state??null,
        areas:areas.map(a=>a.id),digest:crowdDigest(state)};
    },
    /** For tests and harnesses: the plain crowd state. */
    state,
    dispose(){if(disposed)return;disposed=true;view.dispose();},
  };
}
