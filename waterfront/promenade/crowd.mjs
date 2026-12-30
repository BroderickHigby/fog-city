import {curbsideDoorPoint,boardingPath} from '../passenger-door.mjs';
import { BOARD, ALIGHT } from '../boarding/script.mjs';
import { doorPace } from '../boarding/door-times.mjs';
import {willReachWalker} from './crosswalks.mjs';
import {LIVELY,eagerPace,pathLeft} from '../lively-fares/pace.mjs';
import {cabThreat} from './reaction.mjs';
import {MARINA_WALK_WIDTH} from '../curbs.mjs';
import {jogSteer,jogCarry} from './runners/gait.mjs';
import {BODIES,aroundPlayer,wayAround,clearance} from './walk-around.mjs';
import {standHeld} from '../small-talk/hold.mjs';
import {TUMBLE,bodyGround,clearOfCar,knockOver,leapAway,stepAside,stepTumble} from './tumble.mjs';
import {noticeFastCar,noticeLoud,stepThrill} from './thrills.mjs';
// The promenade's people, as a deterministic simulation stepped at the game's DT. No three.js,
// DOM, clock or Math.random: every choice comes from a per-person seeded generator, so the same
// cab inputs give the same crowd. State is plain data, updated in place for speed.
//
// Ordinary city life, never targets. People walk the raised strip and the Ferry plaza at their own
// pace, keep right, step around street props and each other, pause, wait at a junction mouth
// while the cab could reach the crossing, and cross when it is clear. The cab is watched with the
// game's own dodge prediction (src/sim/dodge.ts): its predicted footprint (vehicleOfCar), the
// first moment it reaches a person (sweepHit, DODGE_PROFILE.person margin, REACT_S), the dive on
// foot at human speeds (redirectDive, advanceDodge) and, as the last guarantee, a shove clear of
// its body drawn as a stumble (leapShape; render/human-motion.ts leapDrawOffset).
import {vehicleOfCar,sweepHit,sweepClearance,boxDistance,DODGE_PROFILE,REACT_S,WATCH_M,DODGE_MIN_SPEED,redirectDive,advanceDodge,leapShape} from '../../src/sim/dodge.ts';
import {CAR} from '../../src/sim/car.ts';
import {DT} from '../../src/sim/contract.ts';
import {NB_EMBARCADERO} from '../street-repairs/sites.mjs';
import {AREAS,STRIP_BAND,STRIP_WIDTH,JUNCTION_TOP,PAINT_TOP,ROAD_TOP,PLAZA_TOP,makeFrame,framePoint,frameProject,stripRuns,plazaBand,frameObstacles,solidAt,makeSurface} from './places.mjs';
import {raceQuiet} from './race-quiet.mjs';
import {runSteps} from '../air-perf/steps.mjs';

export {DT};
export const PROFILE=DODGE_PROFILE.person;
/** Keep the sidewalks active around both the parked cab and its driver on foot. */
export const SIM_RADIUS=230;
/** The same for the many extra people of a computer's sidewalks (just past where people are drawn, view.js FAR_M). */
const BUSY_RADIUS=182;
/** Beyond this many metres from the cab (and the player on foot) a person replans their walking line a third as often. */
const FAR_R=60;
/** On busy streets nobody beyond the reach of the real bodies (promenade/view.js) moves in every tick: from 38 m on in every second,
 * from FAR_R on in every third, from 110 m on in every sixth, as many ticks at once. Nobody sees it, and they are most of the crowd. */
const HALF_R=38,FAR_TICKS=3,MORE_FAR_R=110;
/** The time (s) that the person who moves now takes in one go. */
let stepS=DT;
const BODY_R=.26,LOOK_AHEAD=3.6,PASS_GAP=.62,MAX_CROSSING=24,LATERAL_MPS=.75,ACCEL=1.6;
const SEED=0x5f3759df;

// ------------------------------------------------------------------ deterministic random
function next(w){
  // mulberry32 on the person's own state: plain number, survives JSON.
  let t=(w.rng=(w.rng+0x6d2b79f5)|0);
  t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);
  return ((t^(t>>>14))>>>0)/4294967296;
}
const range=(w,a,b)=>a+(b-a)*next(w);
function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}

// ------------------------------------------------------------------ places
function* buildTracks(route,world,curbs,extra,areas){
  const tracks=[],tents=[],pigeons=[];
  for(const area of areas){
    for(const side of area.sides){
      const f=makeFrame(route,area.s[0]-30,area.s[1]+30,side);
      const runs=stripRuns(f,curbs,area.s[0],area.s[1],world);
      yield;
      if(!runs.length)continue;
      const obstacles=frameObstacles(f,world,extra);
      yield;
      const band=area.id==='marina'&&side===1 ? [STRIP_BAND[0],MARINA_WALK_WIDTH-.38] : STRIP_BAND;
      tracks.push({id:tracks.length,area:area.id,kind:'strip',side,frame:f,runs,obstacles,band:()=>band,base:JUNCTION_TOP});
      if(area.plaza&&side>0){
        const [p0,p1]=area.plaza.s,bands=[];
        for(let s=Math.ceil(p0);s<=p1;s++)bands.push(plazaBand(f,world,s));
        const runsP=[];let cur=null;
        bands.forEach((b,i)=>{const s=Math.ceil(p0)+i;if(b&&!cur)cur=[s,s];if(b)cur[1]=s;if(!b&&cur){if(cur[1]-cur[0]>12)runsP.push(cur);cur=null;}});
        if(cur&&cur[1]-cur[0]>12)runsP.push(cur);
        const band=(s)=>bands[Math.max(0,Math.min(bands.length-1,Math.round(s)-Math.ceil(p0)))]??[STRIP_WIDTH+.9,STRIP_WIDTH+3.3];
        const plaza={id:tracks.length,area:area.id,kind:'plaza',side,frame:f,runs:runsP,obstacles:obstacles.filter(o=>o.u>STRIP_WIDTH),band,base:PLAZA_TOP,tents:[]};
        // Market canopies along the front of the Ferry Building (Foodwise's Ferry Plaza Farmers Market):
        // 3 m tents with 2.6 m between, their open side to the strip, clear of trees and the arcade.
        for(const [m0,m1] of area.market??[]){
          for(let s=m0+1.6;s<=m1-1.6;s+=5.6){
            const b=band(s);if(!b||b[1]-b[0]<6.5)continue;
            const u=b[0]+3.6,p=framePoint(f,s,u,{});
            if(solidAt(world,p.x,p.z,1.6)||obstacles.some(o=>Math.hypot(o.x-p.x,o.z-p.z)<o.r+2.2))continue;
            const tent={s,u,x:p.x,z:p.z,heading:Math.atan2(-p.nx,p.nz)};
            tents.push(tent);plaza.tents.push(tent);
            plaza.obstacles.push({s,u,r:1.75,kind:'tent',x:p.x,z:p.z});
          }
        }
        plaza.obstacles.sort((a,b)=>a.s-b.s||a.u-b.u);
        if(runsP.length)tracks.push(plaza);
        for(const [s,count] of area.pigeons??[]){
          const b=band(s);if(!b)continue;
          const p=framePoint(f,s,b[0]+1.2,{});pigeons.push({x:p.x,z:p.z,count,s,track:plaza.id});
        }
      }
    }
  }
  return {tracks,tents,pigeons};
}

function runAt(track,s){return track.runs.findIndex(r=>s>=r[0]-1e-6&&s<=r[1]+1e-6);}

// ------------------------------------------------------------------ people
function person(id,track,s,u,dir,props={}){
  const w={id,track:track.id,run:runAt(track,s),s,u,dir,uPref:u,pref:1.3,v:0,mode:'walk',timer:0,
    x:0,z:0,heading:0,base:track.base,dodge:null,jog:false,dog:false,leader:-1,chat:false,
    mate:-1,rng:hash(SEED^Math.imul(id+1,0x9e3779b1)),nextPause:0,crossing:null,overrides:0,dodges:0,waits:0,tx:0,tz:0,uLine:undefined,...props};
  if(w.run<0){w.run=nearestRun(track,s);const r=track.runs[w.run];w.s=Math.max(r[0]+.5,Math.min(r[1]-.5,s));}
  w.look=hash(w.rng^0xa5a5a5);
  w.nextPause=range(w,40,200);
  return w;
}
function keepRight(track,dir){return track.side*dir>0;}
function prefU(w,track){
  const [a,b]=track.band(w.s);
  const outer=keepRight(track,w.dir);
  const t=outer?range(w,.55,.9):range(w,.1,.45);
  return a+(b-a)*t;
}

// Conversations start at the edge of the pedestrian flow. Both friends have a
// real spot and a destination. When the talk ends they join the foot traffic.
const MEETINGS=[
  ['ferry','plaza',42],['ferry','plaza',196],['wharf','strip',2330],
  ['piers','strip',1172],['north-piers','strip',1974],['bay','strip',3617],
  ['fort','strip',4560],['marina','strip',5268],['crissy','strip',6974],
  // Stop just before and after the stalls, then join the foot traffic.
  ['ferry','plaza',116],['ferry','plaza',165],['ferry','plaza',246],['ferry','plaza',297],
];

function placeFriends(state,spawn,density){
  if(density<.2)return;
  for(const [area,kind,anchor] of MEETINGS){
    const track=state.tracks.find(t=>t.area===area&&t.kind===kind&&t.side===1);
    if(!track)continue;
    for(let offset=0;offset<=12;offset+=1.5){
      const s=anchor+offset,run=track.runs.find(([a,b])=>s-1>a&&s+1<b);
      if(!run)continue;
      const band=track.band(s);
      const u=kind==='plaza'?band[0]+.55:band[1]-.35;
      const spots=[[s-.73,u],[s+.73,u+.15]].map(([along,out])=>({
        along,out,...framePoint(track.frame,along,out),
      }));
      if(spots.some(p=>p.out>track.band(p.along)[1]||solidAt(state.world,p.x,p.z,.38)
        ||track.obstacles.some(o=>Math.hypot(p.x-o.x,p.z-o.z)<o.r+.55)
        ||state.people.some(w=>Math.hypot(p.x-w.x,p.z-w.z)<1.1)))continue;
      const [a,b]=spots.map(p=>spawn(track,{mode:'talk',timer:22+anchor%23},p.along,p.out,1));
      for(const [speaker,listener,point] of [[a,b,spots[0]],[b,a,spots[1]]]){
        speaker.friend=listener.id;speaker.x=point.x;speaker.z=point.z;
      }
      a.heading=Math.atan2(b.x-a.x,a.z-b.z);
      b.heading=Math.atan2(a.x-b.x,b.z-a.z);
      // Both leave along increasing s. The friend already farther along leads.
      b.mate=a.id;a.leader=b.id;
      break;
    }
  }
}

/** Everyone, placed. `options.density` scales the head counts (default 1). */
export const createCrowd=(route,world,curbs,options)=>runSteps(crowdSteps(route,world,curbs,options));
/** The same crowd in steps (air-perf/steps.mjs): behind the start menu, which answers between two of them. */
export function* crowdSteps(route,world,curbs,options={}){
  const extra=options.obstacles??[];
  const areas=options.areas ?? AREAS;
  const {tracks,tents,pigeons}=yield* buildTracks(route,world,curbs,extra,areas);
  // More stalls of the farmers market, whose people the street acts bring (park-life 'market-stand'): last, so the others keep theirs.
  for(const {x,z,heading} of options.stalls??[])tents.push({x,z,heading});
  const people=[],density=options.density??1;
  let id=0;
  const spawn=(track,props,s,u,dir)=>{const w=person(id++,track,s,u,dir,props);people.push(w);return w;};
  // Add the newer waterfront walkers after the established route population.
  // A busier Marina then leaves hails, outfits and walking patterns elsewhere stable.
  const extraWalks=areas.filter(a=>a.extra).map(a=>({...a,...a.extra,spread:true}));
  // The busy sidewalks of a computer (options.busy): one more person every `busy` metres of each sidewalk, and more dogs.
  const busyWalks=options.busy?areas.filter(a=>a.busy).map(a=>{
    const length=tracks.filter(t=>t.area===a.id&&t.kind==='strip').reduce((n,t)=>n+t.runs.reduce((m,r)=>m+r[1]-r[0],0),0),walkers=Math.round(length/a.busy);
    return {...a,walkers,joggers:Math.min(a.joggers??0,.1),dogs:Math.round(walkers/14),plaza:null,spread:true,busier:true};
  }):[];
  for(const area of [...areas,...extraWalks,...busyWalks]){
    yield;
    const mine=tracks.filter(t=>t.area===area.id);
    const strips=mine.filter(t=>t.kind==='strip' && (!area.extra || area.spread || t.side===1)),plaza=area.busier?null:mine.find(t=>t.kind==='plaza');
    if(!strips.length)continue;
    const g={rng:hash(SEED^area.id.length*7919^area.s[0]^(area.busier?0x3c6ef372:0))};
    const first=people.length;
    const total=strips.reduce((n,t)=>n+t.runs.reduce((m,r)=>m+r[1]-r[0],0),0);
    const count=Math.round(area.walkers*density);
    let dogs=area.dogs??0;
    const dogQuota=Math.min(count, Math.round(dogs*density));
    let assignedDogs=0,marinaJoggers=0;
    for(let k=0;k<count;k++){
      // A spot by length along all strip runs of the area.
      let at=area.spread?(k+range(g,.18,.82))*total/count:range(g,0,total),track=strips[0],s=0;
      for(const t of strips)for(const r of t.runs){const len=r[1]-r[0];if(at<=len&&!s){track=t;s=r[0]+at;}at-=len;}
      if(!s){track=strips[0];s=track.runs[0][0]+1;}
      const withDog=area.spread && assignedDogs<dogQuota && k+.5>=(assignedDogs+.5)*count/dogQuota;
      const dir=next(g)<.5?1:-1,jog=!withDog && next(g)<area.joggers;
      const w=spawn(track,{jog},s,0,dir);
      if(jog&&track.area==='marina'){
        const variant=marinaJoggers++%4;
        if(variant<2)w.runnerOutfit=variant===0?'shirtless-shorts':'tank-shorts';
      }
      w.pref=jog?range(w,2.75,3.25):Math.min(1.68,Math.max(.98,1.32+(next(w)+next(w)+next(w)-1.5)*.24));
      w.u=w.uPref=prefU(w,track);
      if(withDog || (!area.spread&&!jog&&dogs>0&&next(g)<.35)){w.dog=true;dogs--;assignedDogs++;w.pref=Math.min(w.pref,1.2);w.uPref=w.u=Math.min(w.u,1.3);}
      // Some people walk in twos, side by side at one pace.
      if(!jog&&!w.dog&&next(g)<.2&&k+1<count){
        const mate=spawn(track,{leader:w.id,pref:w.pref},s-.15*dir,Math.min(STRIP_BAND[1],Math.max(STRIP_BAND[0],w.u+(w.u>1.2?-.72:.72))),dir);
        mate.uPref=mate.u;w.mate=mate.id;k++;
      }
    }
    if(area.busier)for(let i=first;i<people.length;i++)people[i].busy=true;
    if(plaza){
      const pl=Math.round(area.plaza.walkers*density),len=plaza.runs.reduce((n,r)=>n+r[1]-r[0],0);
      for(let k=0;k<pl;k++){
        let at=range(g,0,len),s=plaza.runs[0][0];
        for(const r of plaza.runs){if(at<=r[1]-r[0]){s=r[0]+at;break;}at-=r[1]-r[0];}
        const w=spawn(plaza,{},s,0,next(g)<.5?1:-1);
        w.pref=Math.min(1.5,Math.max(.9,1.2+(next(w)-.5)*.4));w.u=w.uPref=prefU(w,plaza);
        if(dogs>0&&next(g)<.3){w.dog=true;dogs--;}
      }
      // Shoppers at the stalls: standing at the open side, now and then talking.
      for(const tent of plaza.tents){
        const n=next(g)<.55?2:1;
        for(let k=0;k<n;k++){
          const s=tent.s+(n===1?range(g,-.6,.6):k?.7:-.7),u=tent.u-2.35+range(g,-.15,.15);
          const w=spawn(plaza,{mode:'stand',chat:next(g)<.4},s,u,1);
          w.face={x:tent.x,z:tent.z};
          if(k===0)tent.customer=w.id;
        }
      }
    }
    // A few people simply stand on the strip: looking at the bay or the Green, phones out.
    for(let k=0;k<(area.spread?0:Math.round((area.id==='marina'?3:2)*density));k++){
      const track=strips[k%strips.length],r=track.runs[Math.floor(range(g,0,track.runs.length))];
      const margin=Math.min(6,(r[1]-r[0])*.25);
      const s=range(g,r[0]+margin,r[1]-margin);
      const w=spawn(track,{mode:'stand'},s,range(g,1.55,1.9),1);w.face=null;w.lookOut=true;
    }
  }
  const surface=makeSurface(world,curbs,options.curbTop,options.apronHeight,options.deckHeight);
  const state={tick:0,busy:!!options.busy,lively:!!options.lively,tumble:!!options.tumble,others:[],riderReady:options.riderReady,doorMove:options.doorMove??null,people,tracks,tents,pigeons,passenger:null,fareKey:null,prevCar:null,stats:{dodges:0,overrides:0,waits:0,minClear:Infinity,knocked:0,leaps:0},surface,onRoad:options.onRoad??null,route,world,curbs,traffic:options.traffic??[],standing:options.standing??(()=>[]),crossing:[]};
  /** Move a walker by (dx, dz) m and keep it: a walker's place is its spot along its lane (s) and across
   * it (u), and every tick sets x and z from those, so a push written only to x and z is gone by the next
   * tick (#815: people kept apart that way were pulled back into each other). On a crossing or in a
   * dodge x and z are set from those instead, and this does nothing (false). */
  state.nudge=(w,dx,dz)=>{
    const track=w.track>=0?tracks[w.track]:null;
    if(!track||w.dodge||w.mode==='cross'||!Number.isFinite(w.s)||!Number.isFinite(w.u))return false;
    framePoint(track.frame,w.s,w.u,tmp2);
    const du=dx*tmp2.nx+dz*tmp2.nz;
    // (the line it steers to moves with it: else it steers straight back into whoever it was moved off,
    // a tug of war seen as a wobble; the next pick of a line still sees everyone near)
    w.u+=du;w.s+=dx*tmp2.tx+dz*tmp2.tz;if(w.uLine!==undefined)w.uLine+=du;
    framePoint(track.frame,w.s,w.u,tmp2);w.x=tmp2.x;w.z=tmp2.z;
    return true;
  };
  for(const w of people){
    // Nobody starts inside a prop or a stall: walkers step along their run until clear.
    if(w.id%50===49)yield;
    const track=tracks[w.track];
    if(w.mode!=='stand'||!w.face){
      for(let k=0;k<24&&obstacleBlocks(track,w.s,1,w.u,0,.05)<Infinity;k++){
        const r=track.runs[w.run],on=w.s+1.3;w.s=r&&on>r[1]-.5?r[0]+.5+(on-r[1])%Math.max(1,r[1]-r[0]-1):on;
      }
    }
    place(state,w,true);
  }
  yield;
  placeFriends(state,spawn,density);
  for(const w of people){
    const track=tracks[w.track];
    w.tote=!w.jog&&!w.dog&&(track.kind==='plaza'?w.id%3===0:
      (track.area==='wharf'||track.area==='ferry')&&w.id%13===0);
  }
  // One seller in the open space between the produce and the rear crates.
  // Append them after the existing walkers to preserve rider and opening IDs.
  // Deal the cast half a row out of phase so a shopper doesn't face a twin.
  if(density>=.2)for(const track of tracks)for(const i of track.tents?.keys()??[]){
    const n=track.tents.length,tent=track.tents[(i+Math.floor(n/2))%n];
    const buyer=people[tent.customer];
    if(!buyer)continue;
    const vendor=spawn(track,{role:'market vendor',mode:'stand',face:{x:buyer.x,z:buyer.z}},tent.s,tent.u+.17,1);
    place(state,vendor,true);
    vendor.customer=buyer.id;
  }
  return state;
}

// ------------------------------------------------------------------ geometry helpers
const tmp={},tmp2={};
function place(state,w,initial=false,player=null){
  const track=state.tracks[w.track],px=w.x,pz=w.z;
  if(w.mode==='cross'&&w.crossing){
    const c=w.crossing,k=c.len>1e-6?Math.min(1,c.t/c.len):1;
    // Keep right on the crossing: people coming the other way pass, not meet.
    const keep=c.len>2?.38*Math.sin(Math.PI*k):0,ux=c.len>1e-6?(c.bx-c.ax)/c.len:0,uz=c.len>1e-6?(c.bz-c.az)/c.len:0;
    w.x=c.ax+(c.bx-c.ax)*k-uz*keep;w.z=c.az+(c.bz-c.az)*k+ux*keep;w.base=JUNCTION_TOP;
    if(player||w.aside)aroundPlayer(w,player,ux*w.dir,uz*w.dir,state.surface(w.x,w.z,w.base),stepS);
  }else if(!w.dodge){
    framePoint(track.frame,w.s,w.u,tmp);w.x=tmp.x;w.z=tmp.z;w.base=track.base===PLAZA_TOP?PLAZA_TOP:(w.u<0?ROAD_TOP:JUNCTION_TOP);
    if(w.aside)aroundPlayer(w,null,tmp.tx,tmp.tz,0,stepS); // (on a sidewalk giveRoom does it; this only ends the side step of a crossing)
  }
  // The opening frame has no previous position to derive a heading from.
  // Face the stall, the view, or the tangent of the actual walking lane.
  if(initial){
    w.heading=w.mode==='stand'?standingLook(w,track):Math.atan2(tmp.tx*w.dir,-tmp.tz*w.dir);
    return;
  }
  const dx=w.x-px,dz=w.z-pz;
  // The path speed w.v excludes lateral steps around people and obstacles.
  w.groundSpeed=state.tick>0&&!w.jog&&w.mode==='walk'&&!w.dodge ? Math.hypot(dx,dz)/stepS : undefined;
  if(dx*dx+dz*dz>4e-6&&Number.isFinite(px)){
    const bearing=Math.atan2(dx,-dz);
    // When two sidewalk segments meet at a bend the tangent can change in one tick.
    // Let a moving runner turn their shoulders into the new direction over several strides.
    if(w.jog&&state.tick>0&&!w.dodge)turnToward(w,bearing,6);
    else if(w.friend!==undefined&&w.mode==='walk'&&!w.dodge)turnToward(w,bearing,3.8);
    else w.heading=bearing;
  }
}
const wrap=(a)=>Math.atan2(Math.sin(a),Math.cos(a));
/** Turn on the spot toward a bearing at a person's pace (no snapping round). */
function turnToward(w,target,rate=3.2){
  const d=wrap(target-w.heading),m=rate*stepS;w.heading=wrap(w.heading+Math.max(-m,Math.min(m,d)));
}
/** Where a person not walking looks: the stall, the view, or back the way they came when turning. */
function standingLook(w,track){
  framePoint(track.frame,w.s,w.u,tmp);
  if(w.mode==='turn')return Math.atan2(-w.dir*tmp.tx,w.dir*tmp.tz);
  if(w.face)return Math.atan2(w.face.x-w.x,-(w.face.z-w.z));
  if(w.lookOut)return Math.atan2(tmp.nx,-tmp.nz);
  return null;
}
function obstacleBlocks(track,s,dir,u,ahead,pad=0){
  // Obstacles are sorted by s: scan the window [s, s + dir * ahead].
  const lo=Math.min(s,s+dir*ahead)-2,hi=Math.max(s,s+dir*ahead)+2,obs=track.obstacles;
  let a=0,b=obs.length;
  while(a<b){const m=(a+b)>>1;if(obs[m].s<lo)a=m+1;else b=m;}
  for(let i=a;i<obs.length&&obs[i].s<=hi;i++){
    const o=obs[i],along=(o.s-s)*dir;
    if(along<-o.r-.1||along>ahead+o.r)continue;
    if(Math.abs(o.u-u)<o.r+BODY_R+.08+pad)return Math.max(0,along-o.r);
  }
  return Infinity;
}
function grid(state,active,guests){
  const cells=new Map();
  // (numeric cell keys: a string per person per tick was most of the crowd's garbage; air-perf 2026-12-03)
  const add=w=>{const k=cellKey(Math.floor(w.x/3),Math.floor(w.z/3));let c=cells.get(k);if(!c)cells.set(k,c=[]);c.push(w);};
  for(const w of active)add(w);
  for(const w of guests)if(w.visible!==false)add(w);
  if(state.passenger?.visible)add(state.passenger);
  return cells;
}
const cellKey=(cx,cz)=>(cx+32768)*65536+(cz+32768);
function near(cells,x,z,fn){
  const cx=Math.floor(x/3),cz=Math.floor(z/3);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){const c=cells.get(cellKey(cx+i,cz+j));if(c)for(const o of c)fn(o);}
}
/** People in the corridor ahead: the nearest along-distance at lateral offset u, or Infinity. */
function peopleBlock(cells,w,track,u,ahead,tx,tz,nx,nz){
  let best=Infinity;
  near(cells,w.x,w.z,o=>{
    if(o===w||o.id===w.leader&&Math.abs(o.u-w.u)>.5&&o.track===w.track)return;
    const dx=o.x-w.x,dz=o.z-w.z,along=(dx*tx+dz*tz),lat=dx*nx+dz*nz;
    if(along<=.05||along>ahead)return;
    // Someone walking the same way and no slower is no obstacle.
    const same=o.mode==='walk'&&o.dir===w.dir&&o.track===w.track&&o.v>=w.v-.05;
    if(same&&along>1.1)return;
    if(Math.abs(lat-(u-w.u))<PASS_GAP)best=Math.min(best,along);
  });
  return best;
}
function trackOf(state,w){return w.track>=0?state.tracks[w.track]:(w.exit??w.spot).track;}
/** NaN where nobody can stand (a building, the bay, far off the frame), else the spot's lateral u. */
function walkable(state,track,x,z,hint){
  if(solidAt(state.world,x,z,BODY_R))return NaN;
  const q=frameProject(track.frame,x,z,hint,14);
  return q.u>-6&&q.u<STRIP_WIDTH+22?q.u:NaN;
}

// ------------------------------------------------------------------ the cab
function vehicle(car,prev){
  return vehicleOfCar('cab',car,prev&&prev!==car?prev:null);
}
/** The cab's hit if this person gets out of its way now (reaction.mjs: what they see it doing, at their own moment), else null. */
function threatened(v,w){
  // (asked once a tick for each person: what they remember of the cab counts ticks)
  const asked=v.asked??(v.asked=new Map());
  if(!asked.has(w))asked.set(w,cabThreat(v,w));
  return asked.get(w);
}
/** Where to get out of the cab's way: off its path on the side the person is on, on their feet. */
function dodgeSpot(state,w,v,others){
  const track=trackOf(state,w);
  const rx=-v.fz,rz=v.fx,side=Math.sign((w.x-v.x)*rx+(w.z-v.z)*rz)||1;
  let best=null;
  for(const k of [side,-side])for(const d of [1.3,1.9,2.7,3.6,4.8,5.5])for(const a of [0,.5,-.5]){
    const ca=Math.cos(a),sa=Math.sin(a),dx=(rx*ca-v.fx*sa)*k,dz=(rz*ca-v.fz*sa)*k;
    const x=w.x+dx*d,z=w.z+dz*d;
    const u=walkable(state,track,x,z,w.s);
    if(Number.isNaN(u))continue;
    if(sweepClearance(v,x,z)<PROFILE.margin+.15)continue;
    if(others.some(o=>o!==w&&Math.hypot((o.dodge?o.dodge.tx:o.x)-x,(o.dodge?o.dodge.tz:o.z)-z)<.6))continue;
    // Sidewalk first: stepping off into the road is the last choice. While a race has the street (state.closed)
    // even the farthest free place on the sidewalk comes before the road: the field stops for a person on it.
    const cost=d+(k===side?0:4)+Math.abs(a)*.8+(u<-.1?(state.closed?12:3):0);
    if(!best||cost<best.cost)best={x,z,cost};
  }
  return best;
}
function startDodge(state,w,v,others){
  const spot=dodgeSpot(state,w,v,others);
  if(!spot)return false;
  const vx=w.dodge?w.dodge.vx:w.v*Math.sin(w.heading),vz=w.dodge?w.dodge.vz:-w.v*Math.cos(w.heading);
  const seed=w.dodge?.phase==='dive'&&!w.dodge.leap?w.dodge:{phase:'dive',sx:w.x,sz:w.z,tx:spot.x,tz:spot.z,t:0,dur:0,peak:0,hop:0,leap:false,vx,vz,vmax:PROFILE.speed};
  w.dodge=redirectDive(PROFILE,seed,w.x,w.z,spot.x,spot.z);
  if(w.mode==='cross')w.mode='walk',w.crossing=null;
  w.dodges=(w.dodges??0)+1;state.stats.dodges++;
  return true;
}
// Near and distant bodies share this compass heading. Turn with the actual curved
// escape path, then keep the last footfall's bearing while coming to rest.
function stepDodge(w) {
  const before=w.dodge, next=advanceDodge(before,PROFILE,w.x,w.z);
  if(before.phase==='dive'){
    const dx=next.x-w.x,dz=next.z-w.z;
    // A slow push-off leads with the shoulders. Once underway follow the
    // actual velocity, which can still be turning towards a revised landing.
    if(before.leap||Math.hypot(dx,dz)<.45*DT){
      const ax=before.tx-(before.leap?before.sx:w.x),az=before.tz-(before.leap?before.sz:w.z);
      if(Math.hypot(ax,az)>.05)turnToward(w,Math.atan2(ax,-az),10);
    }else turnToward(w,Math.atan2(dx,-dz),13);
  }
  w.x=next.x;w.z=next.z;w.dodge=next.dodge;
  w.v=next.dodge?Math.hypot(next.dodge.vx,next.dodge.vz):0;
}
/** The last guarantee: nobody stays within PROFILE.override of the cab's body. */
function override(state,w,car,v){
  const fx=Math.sin(car.heading),fz=-Math.cos(car.heading);
  const d=boxDistance(w.x,w.z,car.x,car.z,fx,fz,CAR.halfLength,CAR.halfWidth);
  state.stats.minClear=Math.min(state.stats.minClear,d);
  if(d>=PROFILE.override||Math.abs(car.speed)<.3)return;
  const track=trackOf(state,w);let best=null;
  for(let r=.5;r<=4.5&&!(best&&best.cost<=r);r+=.5)for(let i=0;i<12;i++){
    const a=i*Math.PI/6,x=w.x+Math.cos(a)*r,z=w.z+Math.sin(a)*r;
    if(boxDistance(x,z,car.x,car.z,fx,fz,CAR.halfLength,CAR.halfWidth)<PROFILE.override+.35||Number.isNaN(walkable(state,track,x,z,w.s)))continue;
    // Prefer a spot off the cab's predicted path (dodge.ts OVERRIDE_PATH_COST), so it is not needed again a moment later.
    const cost=r+(v.paths.length&&sweepClearance(v,x,z)<PROFILE.margin?1.5:0);
    if(!best||cost<best.cost)best={x,z,r,cost};
  }
  if(!best)return;
  const {dur,peak}=leapShape(PROFILE,best.r);
  w.dodge={phase:'dive',sx:w.x,sz:w.z,tx:best.x,tz:best.z,t:0,dur,peak,hop:0,leap:true,vx:0,vz:0,vmax:PROFILE.speed};
  w.x=best.x;w.z=best.z;w.v=0;w.overrides=(w.overrides??0)+1;state.stats.overrides++;
  if(w.mode==='cross')w.mode='walk',w.crossing=null;
}
/** Closest the cab's body comes to (x, z) over `horizon` s if it holds its heading and speed. */
function straightReach(car,x,z,horizon){
  const fx=Math.sin(car.heading),fz=-Math.cos(car.heading);let best=Infinity;
  for(let t=0;t<=horizon+1e-9;t+=.1){
    best=Math.min(best,boxDistance(x,z,car.x+fx*car.speed*t,car.z+fz*car.speed*t,fx,fz,CAR.halfLength,CAR.halfWidth));
  }
  return best;
}
function crossingClear(v,car,c){
  if(Math.abs(car.speed)<.4){
    // A stopped cab on the crossing still blocks it.
    const fx=Math.sin(car.heading),fz=-Math.cos(car.heading);
    for(let k=0;k<=1;k+=.25)if(boxDistance(c.ax+(c.bx-c.ax)*k,c.az+(c.bz-c.az)*k,car.x,car.z,fx,fz,CAR.halfLength,CAR.halfWidth)<1)return false;
    return true;
  }
  const n=Math.max(2,Math.ceil(c.len));
  for(let i=0;i<=n;i++){
    const k=i/n,hit=sweepHit(v,c.ax+(c.bx-c.ax)*k,c.az+(c.bz-c.az)*k,1.4);
    if(hit)return false;
  }
  return true;
}

// ------------------------------------------------------------------ one person, one tick
// Walkers ask for the same few metres ahead of them many times a second, so the answers are kept on a
// grid of 20 by 10 cm for three seconds (the side streets' curbs arrive while the player drives).
const RAISED_S=5,RAISED_U=10,RAISED_TICKS=180,RAISED_ACROSS=128,RAISED_AHEAD=20;
/** Is the strip raised at s along and u across? (a curb's or deck's contact of at least 10 cm) */
function raisedAt(state,track,s,u){
  const age=Math.floor(state.tick/RAISED_TICKS);
  let memo=track.raised;
  if(!memo||memo.age!==age||memo.curbs!==state.curbs){
    // (a byte for each grid point: 0 not asked yet, 1 no, 2 yes)
    const f=track.frame,i0=Math.floor((f.s0-RAISED_AHEAD)*RAISED_S),size=(Math.ceil((f.s1+RAISED_AHEAD)*RAISED_S)-i0+1)*RAISED_ACROSS;
    const at=memo?.at.length===size?memo.at.fill(0):new Uint8Array(size);
    memo=track.raised={age,curbs:state.curbs,i0,at};
  }
  const i=Math.round(s*RAISED_S),j=Math.round(u*RAISED_U),across=j+RAISED_ACROSS/2;
  const key=across>=0&&across<RAISED_ACROSS?(i-memo.i0)*RAISED_ACROSS+across:-1;
  let up=memo.at[key]===2;
  if(!memo.at[key]){
    framePoint(track.frame,i/RAISED_S,j/RAISED_U,tmp2);
    up=state.curbs.contact(tmp2.x,tmp2.z)>=.1;
    if(key>=0&&key<memo.at.length)memo.at[key]=up?2:1;
  }
  return up;
}
/** Along-distance to where the raised strip stops under line u (a hole, a driveway), or Infinity. */
function stripEnds(state,track,w,u,ahead){
  const run=track.runs[w.run];
  for(let d=.6;d<=ahead;d+=.9){
    const s=w.s+w.dir*d;
    if(run&&(s>run[1]||s<run[0]))return Infinity;
    if(!raisedAt(state,track,s,u))return d;
  }
  return Infinity;
}
/** The cab's body in the corridor along line u: along-distance to it, or Infinity. */
function cabBlocks(car,w,u,ahead,tx,tz,nx,nz){
  const fx=Math.sin(car.heading),fz=-Math.cos(car.heading),lat=u-w.u;
  for(let d=0;d<=ahead;d+=.4){
    const x=w.x+tx*d+nx*lat,z=w.z+tz*d+nz*lat;
    if(boxDistance(x,z,car.x,car.z,fx,fz,CAR.halfLength,CAR.halfWidth)<BODY_R+.15)return d;
  }
  return Infinity;
}
// Estimate where our paths meet, at most one stride ahead. Keep the passing
// lane open until shoulders clear, even after the player has gone alongside.
function playerAhead(state,player,w,tx,tz,nx,nz){
  if(!player)return null;
  const dx=player.x-w.x,dz=player.z-w.z;
  if(dx*dx+dz*dz>64||Math.abs(player.y-state.surface(w.x,w.z,w.base))>1.8)return null;
  const along=dx*tx+dz*tz;
  if(along<-.7)return null;
  const vx=player.speed*Math.sin(player.heading),vz=-player.speed*Math.cos(player.heading);
  const forward=vx*tx+vz*tz,closing=w.pref-forward;
  if(closing<=0&&along>1.1)return null;
  const time=Math.min(.85,Math.max(0,along)/Math.max(.1,closing));
  return {u:w.u+dx*nx+dz*nz+time*(vx*nx+vz*nz),distance:Math.max(0,along+time*forward)};
}
function steer(state,w,track,cells,car,player){
  const f=track.frame;framePoint(f,w.s,w.u,tmp);
  const tx=tmp.tx*w.dir,tz=tmp.tz*w.dir,nx=tmp.nx,nz=tmp.nz;w.tx=tx;w.tz=tz;
  let [a,b]=track.band(w.s);
  // The band a little ahead (the plaza narrows at the clock tower) bounds the line too.
  const [a2,b2]=track.band(w.s+w.dir*2.5);a=Math.max(a,a2);b=Math.min(b,b2);
  if(w.dog&&track.kind==='strip'){a=Math.max(a,.85);b=Math.min(b,1.5);}
  if(b<a)b=a;
  const cabNear=Math.abs(car.x-w.x)<9&&Math.abs(car.z-w.z)<9;
  const passing=playerAhead(state,player,w,tx,tz,nx,nz);
  const playerBlock=u=>passing&&Math.abs(u-passing.u)<.72?passing.distance:Infinity;
  const blocked=(u,ahead)=>{
    let free=Math.min(playerBlock(u),obstacleBlocks(track,w.s,w.dir,u,ahead),peopleBlock(cells,w,track,u,ahead,tx,tz,nx,nz));
    if(cabNear)free=Math.min(free,cabBlocks(car,w,u,Math.min(ahead,free),tx,tz,nx,nz));
    // The strip's end costs the most to look for (a curb lookup every 0.9 m), so look last, and no farther than what is already in the way.
    return track.kind==='strip'?Math.min(free,stripEnds(state,track,w,u,Math.min(ahead,free))):free;
  };
  // Joggers plan their own line and pace (runners/gait.mjs: early passing, no weaving, eased pace).
  if(w.jog&&w.leader<0){jogSteer(state,w,track,{a,b,blocked,maxCrossing:MAX_CROSSING});return;}
  // A pair walks side by side, or in single file where the walkway is too narrow for two.
  const lead=w.leader>=0?state.people[w.leader]:null;
  const together=lead&&lead.track===w.track&&lead.mode==='walk'&&!lead.dodge&&Math.abs(lead.s-w.s)<6;
  let behind=0;
  if(together){
    const side=w.pairSide??(w.pairSide=w.u>=lead.u?1:-1);
    let line=Math.min(b,Math.max(a,lead.u+side*.72));
    if(Math.abs(line-lead.u)<.6){line=Math.min(b,Math.max(a,lead.u-side*.72));}
    if(Math.abs(line-lead.u)<.6){line=lead.u;behind=1.1;}
    // Someone coming the other way, or a lamp or tree on our side: fall in behind the leader.
    if(!behind&&(playerBlock(line)<LOOK_AHEAD||peopleBlock(cells,w,track,line,LOOK_AHEAD+2,tx,tz,nx,nz)<LOOK_AHEAD+2||obstacleBlocks(track,w.s,w.dir,line,LOOK_AHEAD)<LOOK_AHEAD
      ||track.kind==='strip'&&stripEnds(state,track,w,line,LOOK_AHEAD)<LOOK_AHEAD)){line=lead.u;behind=1.1;}
    // Drop back before stepping into line behind the leader, never through them.
    if(behind&&(lead.s-w.s)*lead.dir<.9&&Math.abs(w.u-lead.u)>.2)line=w.u;
    w.uLine=line;
  }
  const mate=w.mate>=0?state.people[w.mate]:null,mateBeside=mate&&mate.track===w.track&&!mate.dodge&&Math.abs(mate.s-w.s)<.8&&Math.abs(mate.u-w.u)>.4;
  // Choose a lateral line every few ticks (staggered), or at once when the current one is blocked.
  const ahead=LOOK_AHEAD+w.v*1.2;
  // (the extra people of a busy sidewalk look less often when they are far from the player: `lazy`)
  const lazy=w.busy&&w.far&&(state.tick+w.id)%6!==0;
  const here=together?Infinity:lazy?w.hereHeld??Infinity:w.hereHeld=blocked(w.u,ahead);
  if(!together&&((state.tick+w.id)%(w.far?24:8)===0||here<1.6&&!lazy)){
    let pick=w.uLine??w.uPref,cost=Infinity;
    for(let u=a;u<=b+1e-6;u+=.16){
      const base=Math.abs(u-w.uPref)*.9+Math.abs(u-w.u)*.6;
      // A pair's leader does not sidestep into its partner walking alongside.
      const mateCost=mateBeside&&Math.abs(u-mate.u)<.62&&Math.sign(u-w.u)===Math.sign(mate.u-w.u)?4:0;
      // (air-perf 3: the blocked share only adds, so a line that cannot beat the best so far is not
      // tested: the same pick, without most of the corridor tests; the sum keeps its old order)
      if(!(base+mateCost<cost))continue;
      const free=blocked(u,ahead);
      let c=base+(free<ahead?(ahead-free)*2.2:0);
      if(mateCost)c+=4;
      if(c<cost){cost=c;pick=u;}
    }
    w.uLine=pick;
  }
  const line=Math.min(b,Math.max(a,w.uLine??w.uPref));
  // Ease the first side step into the walking lane as a conversation breaks up.
  const sidePace=w.friend===undefined?LATERAL_MPS:Math.min(LATERAL_MPS,(w.groundSpeed??0)+ACCEL*stepS);
  w.u+=Math.max(-sidePace*stepS,Math.min(sidePace*stepS,line-w.u));
  // Pace: our own, or the pace of whoever is right ahead; a pair keeps together.
  let want=w.pref;
  const block=lazy?w.blockHeld??Infinity:w.blockHeld=blocked(w.u,1.4);
  // Off the band ahead (a corner of the plaza): slow to a shuffle while stepping back onto it.
  if(w.u>b+.08||w.u<a-.08)want=Math.min(want,.35);
  if(together){
    w.dir=lead.dir;
    const gap=(lead.s-w.s)*w.dir-(behind||.1);
    want=Math.max(0,Math.min(w.pref*1.25,lead.v+gap*.9));
  }
  // Friends walking abreast match pace unless the player steps into their path.
  if(block<1.4&&(!together||behind||playerBlock(w.u)<1.4))want=Math.min(want,Math.max(0,(block-.85)*1.6));
  const dv=want-w.v;w.v+=Math.max(-ACCEL*2*stepS,Math.min(ACCEL*stepS,dv));
  w.s+=w.dir*w.v*stepS;
  // Nobody stands nose to nose for long: after a few seconds held up, turn back.
  w.stuck=w.v<.08&&w.pref>.3?(w.stuck??0)+stepS:0;
  if(w.stuck>3){w.stuck=0;w.mode='turn';w.timer=range(w,.6,1.4);w.v=0;}
}

/** No step of a walker brings them closer than BODIES to a player who stands or strolls: they slide past to their own side. */
const roomA={},roomB={};
function giveRoom(state,w,track,player,s0,u0){
  if(Math.abs(player.x-w.x)>2||Math.abs(player.z-w.z)>2||Math.abs(player.speed??0)>=2||Math.abs(player.y-state.surface(w.x,w.z,w.base))>1.8)return;
  framePoint(track.frame,s0,u0,roomA);framePoint(track.frame,w.s,w.u,roomB);
  const after=Math.hypot(player.x-roomB.x,player.z-roomB.z);
  if(after>=BODIES||after>=Math.hypot(player.x-roomA.x,player.z-roomA.z))return;
  const across=(player.x-roomA.x)*roomA.nx+(player.z-roomA.z)*roomA.nz,[a,b]=track.band(s0);
  w.s=s0;w.u=u0+(across>0?-1:1)*LATERAL_MPS*stepS;
  if(w.u<Math.min(a,u0)||w.u>Math.max(b,u0)){w.u=u0;w.v=0;} // (no room there: steer turns them back after a few seconds)
}

function endOfRun(state,w,track){
  const r=track.runs[w.run];if(!r)return;
  const edge=w.dir>0?r[1]-.3:r[0]+.3;
  if((w.s-edge)*w.dir<0)return;
  w.s=edge;
  const nextRun=track.runs[w.run+w.dir];
  const gap=nextRun?(w.dir>0?nextRun[0]-r[1]:r[0]-nextRun[1]):Infinity;
  if(w.leader>=0){
    const lead=state.people[w.leader];
    const ahead=lead&&lead.track===w.track&&(lead.run===w.run+w.dir||lead.mode==='wait'||lead.mode==='cross');
    if(!(ahead&&track.kind==='strip'&&gap<=MAX_CROSSING)){w.mode='turn';w.v=0;w.timer=range(w,.3,.9);return;}
  }
  if(track.kind==='strip'&&gap<=MAX_CROSSING){
    const a=framePoint(track.frame,edge,w.u,{}),bS=w.dir>0?nextRun[0]+.4:nextRun[1]-.4,b=framePoint(track.frame,bS,w.u,{});
    const length=Math.hypot(b.x-a.x,b.z-a.z);
    // An interrupted sidewalk can also end at a building or the shore.
    for(let d=0;d<=length;d+=.45){
      const k=d/Math.max(.01,length),x=a.x+(b.x-a.x)*k,z=a.z+(b.z-a.z)*k;
      if(solidAt(state.world,x,z,.65)){
        w.mode='turn';w.v=0;w.timer=range(w,.8,3.2);return;
      }
    }
    w.crossing={ax:a.x,az:a.z,bx:b.x,bz:b.z,len:length,t:0,toRun:w.run+w.dir,toS:bS,clear:0};
    const len=w.crossing.len;w.crossing.need=len<4?.1:.5;
    w.mode='wait';w.v=len<4||w.jog?w.v:0;w.timer=len<4?0:range(w,.4,1.6);
  }else{
    w.mode='turn';w.v=0;w.timer=range(w,.8,3.2);
  }
}

/** Back to the walkway from wherever a dodge or a tumble left them. */
function rejoin(w,track){
  const q=frameProject(track.frame,w.x,w.z,w.s,12);w.s=q.s;w.u=q.u;w.run=runAt(track,w.s);
  w.uLine=undefined;w.v=0;
  if(w.mode==='cross'||w.mode==='wait')w.mode='walk';
  // Out of the way but off the walkway: a stander becomes a walker, and walks back on.
  const [a,b]=track.band(w.s);
  if(w.mode==='stand'&&(w.u<a-.2||w.u>b+.2)){w.mode='walk';w.face=null;w.lookOut=false;}
  if(w.run<0){
    // In a junction mouth: back to the nearest edge of the walkway, at street level.
    const i=nearestRun(track,w.s),r=track.runs[i],toS=w.s<r[0]?r[0]+.4:r[1]-.4,toU=Math.min(b,Math.max(a,w.u)),p=framePoint(track.frame,toS,toU,{});
    w.run=i;w.dir=toS>=w.s?1:-1;
    w.crossing={ax:w.x,az:w.z,bx:p.x,bz:p.z,len:Math.max(1e-6,Math.hypot(p.x-w.x,p.z-w.z)),t:0,toRun:i,toS,toU,clear:1,need:0};
    if(w.mode!=='stand')w.mode='cross';else w.s=toS,w.u=toU;
  }
}

/** The height of the ground a person stands on, and what stops a body there. */
/** The floor a knocked-over body of base height `base` lies on at (x, z): on a carriageway, the asphalt. */
export function fallFloor(state,x,z,base=0){return state.surface(x,z,base<ROAD_TOP&&state.onRoad?.(x,z)?ROAD_TOP:base);}
function groundOf(state,w){
  const own=w.y!==undefined?w.y-state.surface(w.x,w.z,w.base??0):0,lift=Math.abs(own)<.6?own:0,at=w.fall??{};
  if(at.y0===undefined){at.y0=w.y??state.surface(w.x,w.z,w.base??0);at.lift=lift;at.deck=own!==lift;}
  // (on a street the body lies on the drawn asphalt, which stands about ROAD_TOP over the bare ground: someone who
  // walked a park or a plaza at its own ground, or a curb with no base at all, is not dropped under it)
  const base=w.base??0;
  return bodyGround(at,at.y0,(x,z)=>fallFloor(state,x,z,base)+at.lift,(x,z)=>solidAt(state.world,x,z,.12));
}
/**
 * A walker of another street who has a height of their own is on their feet again, on a hill perhaps some feet higher or
 * lower than before: they stand and walk back on the street. (On a pier's deck, which `surface` does not know, they keep theirs.)
 */
function keepToGround(state,g,fall,wasDown){
  if(g.y===undefined||fall.deck)return;
  fall.home.y??=fall.y0;
  if(!g.fall){g.y=fall.home.y;return;}
  if(fall.points)return;
  const to=state.surface(g.x,g.z,g.base??0)+fall.lift,most=2*DT;
  g.y=wasDown?to:g.y+Math.max(-most,Math.min(most,to-g.y));
}
/**
 * The player is on them, or nearly (tumble.mjs): knocked over, a leap, or a step aside. `v`: the car as its threat
 * (vehicle), `hit`: the moment it reaches them, or null.
 */
function meetPlayer(state,w,car,v,player,hit){
  if(w.rides&&!w.fall){
    // A cyclist gets out of the way by himself; the car that touches the bicycle throws him off it.
    if(player||Math.abs(car.speed)<.8||clearOfCar(w,car)>.4)return false;
    knockOver(w,car,w.y);state.stats.knocked++;return true;
  }
  const f=w.fall,speed=Math.abs(car.speed),gap=Math.abs(w.x-car.x)<9&&Math.abs(w.z-car.z)<9?clearOfCar(w,car):Infinity;
  if(!player&&speed>=TUMBLE.knock&&gap<TUMBLE.touch&&!(f?.again>0)&&(f?.phase!=='air'||f.kind==='leap')){
    knockOver(w,car,w.y??state.surface(w.x,w.z,w.base??0));w.dodge=null;w.thrill=null;state.stats.knocked++;return true;
  }
  if(f&&f.phase!=='back'&&f.phase!=='wait')return true;
  if(hit&&!player&&speed>=TUMBLE.leapFrom&&hit.t<TUMBLE.leapWithin){
    const rx=-v.fz,rz=v.fx,off=(w.x-v.x)*rx+(w.z-v.z)*rz,side=Math.sign(off)||1;
    for(const k of [side,-side]){
      const reach=CAR.halfWidth+1.1-k*off,x=w.x+rx*k*reach,z=w.z+rz*k*reach;
      if(reach>5||solidAt(state.world,x,z,BODY_R)||solidAt(state.world,(x+w.x)/2,(z+w.z)/2,BODY_R)||Math.abs(state.surface(x,z,w.base??0)-state.surface(w.x,w.z,w.base??0))>.8)continue;
      // (a little ahead with the car's own way: nobody jumps square to what comes at them)
      leapAway(w,rx*k+v.fx*.25,rz*k+v.fz*.25,Math.max(1.6,reach),hit.t);w.dodge=null;w.thrill=null;state.stats.leaps++;return true;
    }
  }
  if(player){
    const dx=w.x-player.x,dz=w.z-player.z,h=player.heading??Math.atan2(dx,-dz),fx=Math.sin(h),fz=-Math.cos(h),run=Math.abs(player.speed??0);
    // (who runs or sprints is seen coming: they are out of his line before he is there)
    const ahead=dx*fx+dz*fz,seen=run>3.5&&ahead>0&&ahead<run*TUMBLE.runner&&Math.abs(dz*fx-dx*fz)<TUMBLE.foot;
    if(seen||dx*dx+dz*dz<TUMBLE.foot**2&&(player.speed===undefined||run>.2)){stepAside(w,player,fx,fz,.95);return true;}
  }else if(speed<TUMBLE.knock&&gap<(speed>=.15?TUMBLE.near:.02)){
    const s=car.speed<0?-1:1;stepAside(w,car,Math.sin(car.heading)*s,-Math.cos(car.heading)*s,CAR.halfWidth+.75);w.dodge=null;return true;
  }
  return !!w.fall;
}

function stepPerson(state,w,v,car,cells,others,player){
  const track=state.tracks[w.track];
  if(state.tumble&&!w.dog&&!state.taken?.(w.id)){
    const hit=!player&&Math.abs(car.speed)>=TUMBLE.leapFrom&&!w.dodge&&(!w.fall||w.fall.phase==='back'||w.fall.phase==='wait')?threatened(v,w):null;
    if(meetPlayer(state,w,car,v,player,hit)){
      stepTumble(w,{...groundOf(state,w),car,player,back:false,tick:state.tick});
      if(!w.fall){if(w.mode==='cross'||w.mode==='wait'){w.mode='walk';w.crossing=null;}rejoin(w,track);}
      w.base=track.base===PLAZA_TOP?PLAZA_TOP:ROAD_TOP;
      return;
    }
  }
  // Dodging: the sim's own motion on foot, re-aimed if the landing stops being clear.
  if(w.dodge){
    w.groundSpeed=undefined;
    stepDodge(w);
    if(w.dodge&&w.dodge.phase==='dive'&&!w.dodge.leap&&(state.tick+w.id)%6===0&&v.moving&&sweepClearance(v,w.dodge.tx,w.dodge.tz)<PROFILE.margin)startDodge(state,w,v,others);
    if(w.dodge?.phase==='recover'&&threatened(v,w))startDodge(state,w,v,others);
    if(!w.dodge){
      rejoin(w,track);
    }
    w.base=track.base===PLAZA_TOP?PLAZA_TOP:ROAD_TOP;
    return;
  }
  if(threatened(v,w)&&startDodge(state,w,v,others))return;
  if(state.hail?.id===w.id&&!w.onFare){
    w.groundSpeed=0;
    w.v=Math.max(0,w.v-ACCEL*stepS);
    turnToward(w,Math.atan2(car.x-w.x,w.z-car.z),2.5);
    return;
  }
  if(standHeld(state.talk,w,DT)){w.groundSpeed=0;return;} // (they talk with the player on foot: small-talk/)
  if(w.thrill&&stepThrill(state,w,car,track,turnToward,ACCEL)){place(state,w,false,player);return;}
  switch(w.mode){
    case 'talk':{
      const friend=state.people[w.friend];
      w.timer-=stepS;
      if(w.timer<=0||friend.dodge||Math.hypot(w.x-friend.x,w.z-friend.z)>2.3){
        w.mode='depart';w.chat=false;w.uPref=prefU(w,track);
      }else{
        turnToward(w,Math.atan2(friend.x-w.x,w.z-friend.z),2);
        // A conversational turn lasts a few seconds. The listener stays still.
        w.chat=(Math.floor((state.tick+w.friend+w.id)/193)%2===0)===(w.id<friend.id);
      }
      break;
    }
    case 'depart':{
      framePoint(track.frame,w.s,w.u,tmp);
      const towardPath=Math.atan2(w.dir*tmp.tx,-w.dir*tmp.tz);
      turnToward(w,towardPath,2.8);
      // Settle the feet before advancing. The rear friend lets the other lead off.
      if(Math.abs(wrap(towardPath-w.heading))<.06 &&
        (w.leader<0||state.people[w.leader].mode!=='depart'))w.mode='walk';
      break;
    }
    case 'stand':{
      const h=standingLook(w,track);
      if(h!==null)turnToward(w,h,2.4);
      if(w.customer!==undefined){
        const buyer=state.people[w.customer];
        const serving=Math.hypot(w.x-buyer.x,w.z-buyer.z)<3.5;
        const beat=(state.tick+137*w.id)%540;
        w.chat=serving&&beat<164;
        buyer.chat=serving&&beat>=190&&beat<328;
      }
      break;
    }
    case 'pause':case 'turn':{
      w.v=0;w.timer-=stepS;
      const h=standingLook(w,track);if(h!==null)turnToward(w,h,w.mode==='turn'?3.4:2.2);
      if(w.timer<=0){if(w.mode==='turn'){w.dir=-w.dir;w.uPref=prefU(w,track);}w.mode='walk';w.uLine=undefined;w.lookOut=false;}
      break;
    }
    case 'wait':{
      w.v=0;w.timer-=stepS;
      const c=w.crossing,lead=w.leader>=0?state.people[w.leader]:null;
      // (state.closed, set by main.js: a race has the street, so nobody steps off the curb; a short gap in the sidewalk stays open)
      const canCross=()=>!(state.closed&&c.len>=4)&&crossingClear(v,car,c)&&!state.traffic.some(other=>
        other.active&&willReachWalker(w,{x:c.bx,z:c.bz},other,w.pref));
      // A jogger runs on through a crossing that passes the same check now, at the pace it arrived.
      if(w.jog&&!lead&&canCross()){w.mode='cross';w.v=jogCarry(w);break;}
      if(lead){
        if(lead.mode==='cross'||lead.run===c.toRun){if(canCross()){w.mode='cross';w.v=0;}}
        else if(lead.mode!=='wait'&&lead.mode!=='pause'){w.mode='turn';w.timer=.4;w.crossing=null;}
        break;
      }
      if((state.tick+w.id)%5===0){
        if(canCross())c.clear+=5*stepS;else{if(c.clear>0||w.timer<=0)w.waits++,state.stats.waits++;c.clear=0;}
      }
      if(w.timer<=0&&c.clear>=(c.need??.5)){w.mode='cross';}
      else if(w.timer<-25){w.mode='turn';w.timer=1;w.crossing=null;}
      break;
    }
    case 'cross':{
      const c=w.crossing;w.v=Math.min(w.pref,w.v+ACCEL*stepS);c.t+=w.v*stepS;
      if(c.len>1e-6){w.tx=(c.bx-c.ax)/c.len;w.tz=(c.bz-c.az)/c.len;}
      if(c.t>=c.len){w.mode='walk';w.run=c.toRun;w.s=c.toS;if(c.toU!==undefined)w.u=c.toU;w.crossing=null;}
      break;
    }
    default:{
      const s0=w.s,u0=w.u;
      steer(state,w,track,cells,car,player);
      if(player)giveRoom(state,w,track,player,s0,u0);
      if(w.leader<0&&!w.jog){
        w.nextPause-=w.v*stepS;
        if(w.nextPause<=0){w.nextPause=range(w,70,260);w.mode='pause';w.timer=range(w,2,8);w.v=0;
          if(next(w)<.5)w.lookOut=true;else w.lookOut=false;}
      }else if(w.leader>=0){
        const lead=state.people[w.leader];
        if(lead&&lead.track===w.track&&!lead.dodge){
          if(lead.mode==='turn'){w.mode='turn';w.timer=lead.timer+.25;w.v=0;}
          else if(lead.mode==='pause'||lead.mode==='wait'){w.mode='pause';w.timer=.4;w.v=0;w.lookOut=lead.lookOut;}
        }
      }
      endOfRun(state,w,track);
    }
  }
  place(state,w,false,player);
}
function nearestRun(track,s){
  let best=0,d=Infinity;
  track.runs.forEach((r,i)=>{const e=s<r[0]?r[0]-s:s>r[1]?s-r[1]:0;if(e<d){d=e;best=i;}});
  return best;
}

// ------------------------------------------------------------------ the fare's passenger
// A hail belongs to the person already standing on this side of the street.
export function localHail(state, car, canStop, guided = false) {
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const candidates = [];
  for (const w of state.people) {
    if (w.busy || w.onFare || (w.hailBreak??0)>state.tick || w.dodge || w.fall || w.dog || w.jog || w.leader >= 0 || w.mate >= 0 ||
        !['walk','pause','stand','turn'].includes(w.mode)) continue;
    const dx = w.x-car.x, dz = w.z-car.z;
    if (Math.abs(dx)>(guided?95:58) || Math.abs(dz)>(guided?95:58)) continue;
    const ahead = dx*sin-dz*cos, right = dx*cos+dz*sin;
    if (ahead < (guided ? 15 : -9) || ahead > (guided ? 95 : 56) || right < -.25 || right > 15) continue;
    const track = state.tracks[w.track];
    if (track.kind!=='strip') continue;
    const stop = state.route.at(w.s,track.side*Math.max(1,state.route.street(w.s).width/2-1.75));
    if (track.side<0) stop.heading+=Math.PI;
    if (Math.cos(car.heading-stop.heading)<.52) continue;
    const distance = Math.hypot(dx,dz);
    candidates.push({id:w.id,stop:{...stop,side:track.side},distance,score:Math.abs(distance-(guided?65:0))+Math.max(0,-ahead)*.55});
  }
  candidates.sort((a,b)=>a.score-b.score);
  return candidates.find(({stop})=>canStop(stop)) ?? null;
}

export function clearHail(state) {
  if (state.hail) state.people[state.hail.id].hailActive=false;
  state.hail=null;
}
export function streetHail(state, car, canStop) {
  const old=state.hail;
  const resident=old&&state.people[old.id];
  if (old) {
    const dx=resident.x-car.x, dz=resident.z-car.z;
    const ahead=dx*Math.sin(car.heading)-dz*Math.cos(car.heading);
    if (!resident.dodge && !resident.fall && !resident.onFare && Math.hypot(dx,dz)<32 && ahead> -11) return old;
    resident.hailBreak=state.tick+420;
    resident.hailActive=false;
    state.hail=null;
  }
  const offer=localHail(state,car,canStop);
  if(offer && offer.distance<26){
    state.hail=offer;
    state.people[offer.id].hailSince=state.tick;
    state.people[offer.id].hailActive=true;
  }
  return offer;
}

function releaseLocalRider(state) {
  const p = state.passenger, w = p && state.people[p.id];
  if (!w?.onFare) return;
  const area = p.exit ?? p.spot;
  const physical=state.route.nearest(p.x,p.z);
  const side=Math.sign(physical.d)||area.track.side;
  const track = state.tracks.find(t=>t.kind==='strip' && t.side===side &&
    t.frame.s0<=physical.s && t.frame.s1>=physical.s && runAt(t,physical.s)>=0);
  if (track) {
    const q=frameProject(track.frame,p.x,p.z,physical.s,18);
    w.track=track.id;
    w.run=nearestRun(track,q.s);
    const [a,b]=track.runs[w.run], [lo,hi]=track.band(q.s);
    w.s=Math.max(a+.15,Math.min(b-.15,q.s)); w.u=Math.max(lo,Math.min(hi,q.u));
    w.uPref=w.u; w.uLine=undefined; w.v=0; w.mode='walk';
    place(state,w);
  }
  w.onFare=false;
}

export function resetPassenger(state) {
  releaseLocalRider(state);
  clearHail(state);
  state.passenger=null; state.fareKey=null; state.prevCar=null;
}

function curbSpot(state,s,side=1,route=state.route){
  const f=makeFrame(route,Math.max(0,s-30),Math.min(route.length,s+30),side);
  const runs=stripRuns(f,state.curbs);
  const obstacles=frameObstacles(f,state.world);
  let best=null;
  for(const r of runs)for(let t=r[0]+1;t<=r[1]-1;t+=.5){
    const d=Math.abs(t-s);if(best&&d>=best.d)continue;
    if(obstacleBlocks({obstacles},t,1,.62,.01,.15)<Infinity)continue;
    best={s:t,d};
  }
  const track={id:-1,kind:'strip',side,frame:f,runs,obstacles,band:()=>STRIP_BAND,base:ROAD_TOP};
  return {track,s:best?best.s:s,u:best?.62:-.35};
}
// Find a doorway side of this sidewalk, or a clear stretch of promenade when it has no frontage.
function walkOffDestination(state, exit) {
  const {track,s} = exit, frame = track.frame;
  const run = track.runs.find(([a,b]) => s >= a && s <= b) ?? [frame.s0,frame.s1];
  let fallback = {s,u:1.1};
  for (const direction of [1,-1]) {
    for (let distance=2; distance<=22; distance+=2) {
      const along=s+distance*direction;
      if (along<run[0]+.5 || along>run[1]-.5) break;
      const point=framePoint(frame,along,1.1,{});
      if (solidAt(state.world,point.x,point.z,.43) ||
          obstacleBlocks(track,along,direction,1.1,1,.3)<Infinity) break;
      if (Math.abs(fallback.s-s)<distance) fallback={s:along,u:1.1};
      for (let u=2;u<=6;u+=.5) {
        const outward=framePoint(frame,along,u,{});
        if (!solidAt(state.world,outward.x,outward.z,.38)) continue;
        if (u>=2.5 && state.curbs.contact(outward.x,outward.z)>0)
          return {s:along,u:Math.min(u-.75,track.band(along)[1])};
        break;
      }
    }
  }
  return fallback;
}
// The cab and the cars at the curb a rider has to walk around. `standing(car)` gives them as the
// driving contacts do: circles that carry their vehicle's `body` (vehicleBody).
// (`to`: the other end of the walk, for a rider who comes from farther than `standing` looks, about 11 m)
function bodiesAround(state,car,to=car){
  const out=[{x:car.x,z:car.z,heading:car.heading,hl:CAR.halfLength,hw:CAR.halfWidth}], seen=new Set();
  const legs=Math.max(1,Math.ceil(Math.hypot(to.x-car.x,to.z-car.z)/12));
  for(let i=0;i<=(to===car?0:legs);i++)for(const {body} of state.standing({...car,x:car.x+(to.x-car.x)*i/legs,z:car.z+(to.z-car.z)*i/legs})){
    if(!body?.box||seen.has(body.key))continue;
    seen.add(body.key);
    out.push({x:body.x,z:body.z,...body.box});
  }
  return out;
}
/** How far (m) a car may roll before its rider takes a new way to the door: less than a rider at the door reaches. */
const DOOR_MOVED=.08;
/** The path to the cab's door: around the parked cars and the cab when a parked car is near, else around the cab alone. */
function pathToDoor(state,car,p,stance){
  const bodies=bodiesAround(state,car,p);
  if(bodies.length<2)return boardingPath(car,p,stance);
  return wayAround(p,curbsideDoorPoint(car,stance),bodies,(x,z)=>solidAt(state.world,x,z,BODY_R));
}
const STEP_UP=1.2; // m/s: how fast the fare rises or sinks at a curb, not in one frame
/** The height the fare is drawn at: the ground, reached over a stride where it steps (a curb). */
function stepUp({passenger:p,surface}){
  if(!p||p.fall)return;
  if(!p.visible){p.y=undefined;return;}
  const ground=surface(p.x,p.z,p.base),far=p.y===undefined||Math.hypot(p.x-p.yx,p.z-p.yz)>.5;
  p.y=far?ground:p.y+Math.max(-STEP_UP*DT,Math.min(STEP_UP*DT,ground-p.y));
  p.yx=p.x;p.yz=p.z;
}
function updatePassenger(state,car,fare,v,doorFraction,boardPoint){
  const key=fare?(fare.tripId ?? (Math.round(fare.pickup.s*10)+':'+Math.round(fare.drop.s*10)+':'+(fare.riderId??'dispatch'))):null;
  let p=state.passenger;
  if(!fare)state.fareKey=null;
  if(key&&key!==state.fareKey){
    releaseLocalRider(state);
    const hailTick = state.hail?.id === fare.riderId ? state.people[fare.riderId]?.hailSince : undefined;
    clearHail(state);
    state.fareKey=key;
    const resident=state.people[fare.riderId];
    const spot=resident ? {track:state.tracks[resident.track],s:resident.s,u:resident.u}
      : curbSpot(state,fare.pickup.s,fare.pickup.side,fare.streetRoute);
    const pt=framePoint(spot.track.frame,spot.s,spot.u,{});
    if(resident) resident.onFare=true;
    p=state.passenger={tripId:fare.tripId,track:-1,id:resident?.id??(1000000+(hash(Math.round(fare.pickup.s*10))%997)),state:'waiting',spot,x:resident?.x??pt.x,z:resident?.z??pt.z,tote:resident?.tote,heading:resident?.heading??Math.atan2(-pt.nx,pt.nz),v:0,
      base:spot.u<0?ROAD_TOP:JUNCTION_TOP,visible:true,dodge:null,timer:0,dir:1,mode:'stand',rng:hash(key.length*31+Math.round(fare.pickup.s)),tx:0,tz:-1,boardedAt:null,stillFor:0,hailTick};
  }
  if(!p)return;
  const phase=fare?.phase??null,speed=Math.abs(car.speed);
  // An open car's own door (boarding/door-move.mjs), or the sedan's rear door.
  const move=state.doorMove, doorStance=move?.stance??BOARD.stance, exitPoint=move?.exit??ALIGHT.exit;
  const door=()=>curbsideDoorPoint(car,doorStance);
  const walkTo=(x,z,pace,facing,accel=ACCEL)=>{
    const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz);
    p.v=Math.min(pace,p.v+accel*DT,d/DT);
    if(d>1e-6){p.tx=dx/d;p.tz=dz/d;}
    if(facing!==undefined)turnToward(p,facing,4.4);
    else if(d>1e-6)p.heading=Math.atan2(p.tx,-p.tz);
    if(d>1e-6){const k=Math.min(1,p.v*DT/d);p.x+=dx*k;p.z+=dz*k;}
    return d;
  };
  // (off the curb they stand beside the car: on the green bike lane, where the Embarcadero has one)
  const painted=()=>{const at=state.route.nearest(p.x,p.z);return Math.abs(at.d)<14&&NB_EMBARCADERO.includes(state.route.street(at.s)?.id);};
  const baseHere=()=>{p.base=state.curbs.contact(p.x,p.z)>0?JUNCTION_TOP:painted()?PAINT_TOP:ROAD_TOP;};
  if(p.dodge){stepDodge(p);baseHere();return;}
  // Someone waiting for this cab does not run from it pulling in: only from its body itself coming
  // within reach (no widening for what the driver might do), or from it coming in fast.
  const forUs=(p.state==='waiting'||p.state==='hailing')&&phase==='pickup';
  const danger=threatened(v,p)&&(!forUs||speed>6.5||straightReach(car,p.x,p.z,1.2)<.3);
  if((p.state==='waiting'||p.state==='hailing'||p.state==='leaving'||p.state==='walking-off')&&danger){startDodge(state,p,v,[]);return;}
  switch(p.state){
    case 'waiting':case 'hailing':{
      const dx=car.x-p.x,dz=car.z-p.z,d=Math.hypot(dx,dz);
      if(!fare||phase==='expired'||phase==='complete'){p.state='leaving';break;}
      if(phase==='drop'){p.state='approaching';break;}
      p.v=0;
      if(d<23)turnToward(p,Math.atan2(dx,-dz),2.6);
      if(d<24&&p.hailTick===undefined)p.hailTick=state.tick;
      if(d>32)p.hailTick=undefined;
      p.state=d<16?'hailing':'waiting';
      const stopX=car.x-fare.pickup.x, stopZ=car.z-fare.pickup.z, h=fare.pickup.heading;
      const along=stopX*Math.sin(h)-stopZ*Math.cos(h), across=stopX*Math.cos(h)+stopZ*Math.sin(h);
      // At a wide intersection the nearest usable waiting strip can be several
      // metres beyond the booked stopping point. Let that rider approach once
      // the cab has actually parked at its booked curb.
      const t=door(), doorDistance=Math.hypot(p.x-t.x,p.z-t.z);
      const atBookedStop=Math.hypot(stopX,stopZ)<2.9;
      const accessible=doorDistance<(atBookedStop?34:10.8)&&Math.abs(along)<9.5&&Math.abs(across)<5.6;
      p.stillFor=speed<.55&&accessible?p.stillFor+DT:0;
      if(p.stillFor>(state.lively?LIVELY.startAfter:.55)){
        p.approachPath=pathToDoor(state,car,p,doorStance);p.doorAt=door();
        if(p.approachPath.length)p.state='approaching';
      }
      break;
    }
    case 'approaching':{
      if(speed>1.1&&phase==='pickup'){p.state='waiting';p.approachPath=null;p.stillFor=0;p.v=0;break;}
      if(!fare||phase==='expired'){p.state='leaving';break;}
      const stance=door();
      // A car that rolls on while the rider walks takes its door along: the way ends at the door, not where it was.
      if(p.doorAt&&Math.hypot(stance.x-p.doorAt.x,stance.z-p.doorAt.z)>DOOR_MOVED)p.approachPath=null;
      if(!p.approachPath?.length){p.approachPath=pathToDoor(state,car,p,doorStance);p.doorAt=stance;}
      const waypoint=p.approachPath[0]??stance;
      const entryHeading=car.heading+(move?.heading??BOARD.heading);
      // (lively fares: the rider runs to the cab, lively-fares/pace.mjs)
      let pace=state.lively?Math.max(.3,eagerPace(pathLeft(p.x,p.z,p.approachPath))):1.25, facing;
      if(move){
        // Through the last half stride the rider slows and turns toward the
        // handle. Travel direction still follows the waypoints around the body.
        const toRail=Math.hypot(stance.x-p.x,stance.z-p.z);
        const travel=Math.atan2(waypoint.x-p.x,p.z-waypoint.z);
        const turn=Math.max(0,Math.min(1,(.65-toRail)/.58));
        facing=travel+wrap(entryHeading-travel)*turn;
        pace=Math.min(pace,.32+1.8*toRail);
      }
      const d=walkTo(waypoint.x,waypoint.z,pace,facing,state.lively?LIVELY.accel:ACCEL);
      baseHere();
      if(d<.16&&p.approachPath.length>1){p.approachPath.shift();break;}
      if(p.approachPath.length<=1 && d<(move?.1:.05) && speed<.55){
        // The move through an open car's door starts from where the rider stands, still turning to it.
        if(move && Math.abs(wrap(entryHeading-p.heading))>.3)break;
        if(!move){p.x=stance.x;p.z=stance.z;turnToward(p,entryHeading,5);}
        p.v=0;
        // Leave the walker at the door until the exact matching skinned rider can take over.
        if (state.riderReady && !state.riderReady(p.id)) break;
        p.state='boarding';p.boardT=0;p.visible=false;
      }
      break;
    }
    case 'boarding':
      if(!fare||phase==='expired'||speed>1){
        p.state=(!fare||phase==='expired')?'leaving':'waiting';
        p.approachPath=null;p.visible=true;p.stillFor=0;
        break;
      }
      p.boardT+=move ? DT*Math.min(state.lively?LIVELY.door:1,doorPace(p.boardT)) : DT*BOARD.playbackRate*(state.lively?LIVELY.board:1);
      if(p.boardT>=(move?.enter??BOARD).duration){p.state='boarded';p.boardedAt=state.tick;p.stillFor=0;}
      break;
    case 'boarded':{
      p.stillFor=speed<.7?p.stillFor+DT:0;
      if((phase==='complete'||phase==='expired'||!fare)&&car.grounded!==false&&p.stillFor>.35){
        const exitRoute=fare?.streetRoute ?? state.route;
        const point=curbsideDoorPoint(car,exitPoint);
        p.x=point.x;p.z=point.z;baseHere();
        const nearby=exitRoute.nearest(point.x,point.z);
        const side=fare?.depleted ? (nearby.d<0?-1:1) : fare?.drop.side;
        p.exit=curbSpot(state,nearby.s,side,exitRoute);
        const curb=framePoint(p.exit.track.frame,p.exit.s,Math.max(.9,p.exit.u),{});
        if (Math.hypot(curb.x-point.x,curb.z-point.z)>12) {
          // An abandoned booking can end blocks from its route. Walk locally
          // from the landing instead of crossing the city toward the old stop.
          p.localWalk={x:point.x,z:point.z};
          const outward=car.heading+(move?.exitHeading??ALIGHT.heading), bodies=bodiesAround(state,car).slice(1);
          for (let m=.5;m<=5;m+=.5) {
            const x=point.x+m*Math.sin(outward),z=point.z-m*Math.cos(outward);
            if (solidAt(state.world,x,z,BODY_R) || bodies.some(b=>clearance(b,{x,z})<BODY_R)) break;
            p.localWalk={x,z};
          }
        }
        p.state='exiting';p.exitT=0;
      }
      break;
    }
    case 'exiting':{
      p.exitT+=move ? DT*Math.min(state.lively?LIVELY.door:1,doorPace(p.exitT,true)) : DT*ALIGHT.playbackRate*(state.lively?LIVELY.exit:1);
      if(p.exitT>=(move?.leave??ALIGHT).duration){
        const point=curbsideDoorPoint(car,exitPoint);
        p.x=point.x;p.z=point.z;p.heading=car.heading+(move?.exitHeading??ALIGHT.heading);
        p.visible=true;p.v=0;p.state='alighting';p.exitPath=null;baseHere();
      }
      break;
    }
    case 'alighting':{
      if(p.localWalk){p.state='walking-off';p.arrival=0;break;}
      const e=p.exit,pt=framePoint(e.track.frame,e.s,Math.max(.9,e.u),{});
      p.exitPath??=wayAround(p,pt,bodiesAround(state,car,pt),(x,z)=>solidAt(state.world,x,z,BODY_R));
      const next=p.exitPath[0], d=walkTo(next.x,next.z,state.lively?LIVELY.hopAway:1.2);baseHere();
      if(p.exitPath.length>1){if(d<.12)p.exitPath.shift();break;}
      if(d<.25){p.state='walking-off';p.walkS=e.s;p.destination=walkOffDestination(state,e);p.arrival=0;}
      break;
    }
    case 'walking-off': {
      if(p.localWalk){
        const d=walkTo(p.localWalk.x,p.localWalk.z,1.35);baseHere();
        if(d<.18)p.arrival+=DT;
        if(p.arrival>1.4){p.state='gone';p.visible=false;releaseLocalRider(state);}
        break;
      }
      const {track} = p.exit, goal = p.destination;
      const diff=goal.s-p.walkS;
      p.walkS += Math.sign(diff)*Math.min(Math.abs(diff),1.35*DT);
      const turnTowardEntrance=Math.abs(diff)<.25;
      const pt=framePoint(track.frame,p.walkS,turnTowardEntrance?goal.u:1.1,{});
      const d=walkTo(pt.x,pt.z,1.35);baseHere();
      if (turnTowardEntrance && d<.18) {
        p.v=0; p.heading=Math.atan2(pt.nx,-pt.nz);p.arrival+=DT;
      }
      if(p.arrival>1.4 || Math.hypot(car.x-p.x,car.z-p.z)>70){p.state='gone';p.visible=false;releaseLocalRider(state);}
      break;
    }
    case 'leaving':{
      const e=p.exit??p.spot;p.walkS=(p.walkS??e.s)+1.25*DT;
      const pt=framePoint(e.track.frame,Math.min(e.track.frame.s1,p.walkS),p.state==='leaving'?1.5:1.1,{});
      walkTo(pt.x,pt.z,1.25);baseHere();
      if(Math.hypot(car.x-p.x,car.z-p.z)>70||p.walkS>=e.track.frame.s1-.5){p.state='gone';p.visible=false;releaseLocalRider(state);}
      break;
    }
  }
}

// ------------------------------------------------------------------ the step
/** One tick (DT) of everyone near the cab or the player on foot. `car` is the cab's CarState after its own step. */
export function stepCrowd(state,car,fare=null,doorFraction=1,boardPoint,guests=[],player=null){
  raceQuiet(state,car);
  const prev=state.prevCar;state.prevCar={...car};
  const v=vehicle(car,prev);
  const active=[];
  const nearby=(w,p)=>{const r=w.busy?BUSY_RADIUS:SIM_RADIUS;return Math.abs(w.x-p.x)<r&&Math.abs(w.z-p.z)<r;};
  // (all 1,700 are looked through four times a second, or when somebody has gone 10 m since: car, player or a jump of either)
  const at=player??car,c=state.close;
  if(!c||state.tick>=c.until||Math.abs(car.x-c.x)+Math.abs(car.z-c.z)>10||Math.abs(at.x-c.px)+Math.abs(at.z-c.pz)>10){
    const about=(w,p)=>{const r=(w.busy?BUSY_RADIUS:SIM_RADIUS)+14;return Math.abs(w.x-p.x)<r&&Math.abs(w.z-p.z)<r;};
    state.close={until:state.tick+15,x:car.x,z:car.z,px:at.x,pz:at.z,list:state.people.filter(w=>w.fall||about(w,car)||player&&about(w,player))};
  }
  for(const w of state.close.list)if(!w.onFare&&(w.fall||nearby(w,car)||player&&nearby(w,player)))active.push(w);
  const cells=grid(state,active,guests);
  const dodgers=active.filter(w=>w.dodge);
  if(state.lively){
    for(const e of state.louds??[])noticeLoud(state,e,active);
    noticeFastCar(state,car,active);
  }
  state.louds=null;
  for(const w of active){
    // Far from the cab and the player on foot (small on screen), people reconsider their line less often.
    let away=(w.x-car.x)**2+(w.z-car.z)**2;
    if(player)away=Math.min(away,(w.x-player.x)**2+(w.z-player.z)**2);
    w.far=away>FAR_R*FAR_R;
    const calm=state.busy&&away>HALF_R*HALF_R&&!w.dodge&&!w.fall&&!w.thrill&&state.hail?.id!==w.id;
    const ticks=!calm?1:!w.far?2:away>MORE_FAR_R*MORE_FAR_R?FAR_TICKS*2:FAR_TICKS;
    if((state.tick+w.id)%ticks)continue;
    stepS=DT*ticks;
    stepPerson(state,w,v,car,cells,dodgers,player);
    if(w.dodge&&!dodgers.includes(w))dodgers.push(w);
    if(!w.dodge&&!w.fall&&w.attention&&state.tick>=w.attention.start&&w.v<.2){
      if(state.tick>=w.attention.end)w.attention=null;
      else turnToward(w,Math.atan2(w.attention.x-w.x,w.z-w.attention.z),5.5);
    }
  }
  stepS=DT;
  if(state.tumble)for(const g of state.others.length?guests.concat(state.others):guests){
    // The walkers of other streets and parks, the run club and the cyclists keep their own path; what the player does to them happens here.
    if(!g.knockable||g.visible===false||state.taken?.(g.id)||!g.fall&&!(Math.abs(g.x-car.x)<60&&Math.abs(g.z-car.z)<60||player&&Math.hypot(g.x-player.x,g.z-player.z)<7))continue;
    const hit=!player&&Math.abs(car.speed)>=TUMBLE.leapFrom&&(!g.fall||g.fall.phase==='back'||g.fall.phase==='wait')?threatened(v,g):null;
    if(!meetPlayer(state,g,car,v,player,hit))continue;
    const fall=g.fall,down=!!fall.points;
    stepTumble(g,{...groundOf(state,g),car,player,back:true,tick:state.tick});
    keepToGround(state,g,fall,down);
  }
  state.crossing=active.filter(w=>w.mode==='cross'&&w.crossing?.len>2);
  updatePassenger(state,car,fare,v,doorFraction,boardPoint);
  stepUp(state);
  for(const w of active)if(Math.abs(w.x-car.x)<8&&Math.abs(w.z-car.z)<8&&!w.fall&&!(state.tumble&&!w.dog&&!player))override(state,w,car,v);
  const p=state.passenger;
  if(p?.visible&&!p.dodge&&p.state!=='approaching'&&p.state!=='boarding'&&p.state!=='alighting')override(state,p,car,v);
  state.tick++;
  return state;
}

/** Only a few nearby people interrupt what they were doing to look at a horn. */
export function noticeHorn(state,car){
  for(const w of state.people){
    if(w.dodge||w.fall||w.jog||w.v>.2||w.mode==='wait'||w.mode==='cross'||w.id%4===1)continue;
    if((w.lastHorn??-1000)+270>state.tick||Math.hypot(w.x-car.x,w.z-car.z)>18)continue;
    const start=state.tick+6+w.id%18;
    w.attention={x:car.x,z:car.z,start,end:start+65+w.id%49};
    w.lastHorn=state.tick;
  }
}

/** Everyone within `radius` of (x, z), for drawing: the walkers and the visible passenger. */
export function visiblePeople(state,x,z,radius){
  const out=[];
  for(const w of state.people)if(!w.onFare&&Math.abs(w.x-x)<radius&&Math.abs(w.z-z)<radius)out.push(w);
  if(state.passenger?.visible)out.push(state.passenger);
  return out;
}
/** A compact, comparable digest of the crowd (determinism checks). */
export function crowdDigest(state){
  let h=0x811c9dc5;
  const mix=(n)=>{h^=Math.round(n*1000)|0;h=Math.imul(h,0x01000193)>>>0;};
  for(const w of state.people){mix(w.x);mix(w.z);mix(w.v);}
  const p=state.passenger;if(p){mix(p.x);mix(p.z);}
  return h>>>0;
}
