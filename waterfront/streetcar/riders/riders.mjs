// Streetcar riders at the Ferry Building and Washington St platforms. Pure and deterministic:
// stepRiders(model, state, input) returns a new plain-JSON state and never mutates its input.
// No clock and no random numbers: every choice comes from a hash of the rider's id and the tick.
//
// Lifecycle of one rider (`activity` in parentheses):
//   arrives at the platform's access end, only while that point is out of sight (arriving)
//   -> stands at a slot with a small group (waiting, chatting; watching while a car approaches)
//   -> joins the door queue once a car stands with its doors open and there is time (queueing)
//   -> crosses the door corridor into the car (boarding); hidden once its body is inside the wall
//   -> rides hidden in the car (aboard) -> steps out of the other terminal's exit door (alighting)
//   -> walks to the access end (leaving), waits there while it is in sight (crossing-wait), gone.
// Riders never leave their platform's band except inside an open door's corridor of a car that
// stands at the platform. People who are not riders (the promenade crowd) are never touched.
import {DT} from '../../../src/sim/contract.ts';
import {SPEC,SERVICE} from '../layout.mjs';
import {carPose} from '../service.mjs';
import {pathAt,headingOf} from '../alignment.mjs';
import {PLATFORMS,DOOR_TABLE,HIDE_INSET,FLOOR,ISLAND_TOP,STRIP_TOP,wallD,insetOf,doorA} from './platforms.mjs';

export {DT};
export const ID_BASE=810000,ID_SPAN=90000;
/** Most riders alive at once (both platforms and both cars). */
export const POOL=44;
/** A spawn or removal point closer than this to the viewer counts as in sight unless it is behind. */
export const SIGHT_FAR=190,SIGHT_NEAR=35,SIGHT_BEHIND=Math.PI*0.62;
/** A car this far from its stop (arc length) is "arriving": riders turn to watch it. */
export const WATCH_M=170;
const HALF=SPEC.car.length/2,HW=SPEC.car.width/2;
const SEPARATE=.42,DOOR_SPEED=.85,TURN_WALK=3.6,TURN_STAND=2.2,ACCEL=2.4,PASS_S=1.9,ALIGHT_GAP=.95;
export {PLATFORMS};
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const wrap=a=>{a%=2*Math.PI;return a>Math.PI?a-2*Math.PI:a<-Math.PI?a+2*Math.PI:a;};
function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=(n,salt)=>hash((n*2654435761)^salt)/4294967296;

/**
 * The fixed part: the platforms in world terms and the height functions.
 * options.ground(x,z)  collider ground (meshGroundHeight), required
 * options.curbs        { segments } of the route's drawn curbs (exact strip top); optional:
 *                      without it the strip top is ground + 0.385 (within 3 cm of the stone)
 */
export function createRiderModel(alignment,{ground,stripTop=null}={}){
  if(!alignment||typeof ground!=='function')throw TypeError('createRiderModel needs the streetcar alignment and ground(x,z)');
  const plats={};
  for(const p of Object.values(PLATFORMS)){
    const w=alignment.frameWorld(p.portal,p.laneIn),f=p.far&&alignment.frameWorld(p.far.portal,p.far.laneIn);
    plats[p.id]={...p,portalXZ:{x:w.x,z:w.z},farXZ:f?{x:f.x,z:f.z}:null};
  }
  function platformY(p,a,d){
    const w=alignment.frameWorld(a,d);
    if(p.kind==='island')return alignment.railTop(a,clamp(d,p.band[0]-.6,p.edge))+ISLAND_TOP;
    const s=stripTop?.(w.x,w.z);
    return Number.isFinite(s)?s:ground(w.x,w.z)+STRIP_TOP;
  }
  return {alignment,plats,platformY,ground};
}

// ---------- state

/** Cars a group lets go before it boards: most none, about one group in three one, a few two. */
const groupSkip=g=>{const u=unit(g,21);return u<.62?0:u<.9?1:2;};

function rider(state,props){
  const serial=state.serial++;
  return {id:ID_BASE+serial%ID_SPAN,seed:hash(serial*7919+13),plat:null,a:0,d:0,phi:0,v:0,pref:1.25,
    state:'gone',group:-1,slot:-1,q:-1,car:null,door:null,dest:null,seat:0,startle:0,exit:'near',skip:0,letPass:null,wait:0,path:[],...props};
}

/** The opening: small groups at both platforms, a few boarding the car at the door and riders aboard. */
export function initialRiders(model){
  const state={version:1,tick:0,serial:0,groups:0,riders:[],lastAlight:{},seen:{},nextSpawn:{south:0,north:0}};
  const place=(plat,sizes)=>{
    const p=model.plats[plat];let slot=0;
    for(const n of sizes){
      const g=state.groups++;
      for(let k=0;k<n&&slot<p.slots.length;k++,slot++){
        const [a,d]=p.slots[slot],r=rider(state,{plat,a,d,state:'waiting',group:g,slot});
        r.pref=1.05+.4*unit(r.seed,3);r.phi=p.watch>0?0:Math.PI;r.skip=groupSkip(g);state.riders.push(r);
      }
      slot++;   // a free slot between groups
    }
  };
  place('south',[1,3,2,1,2]);
  place('north',[2,1,2]);
  // At each terminal the car stands with its doors open: two (one) riders are already at its door.
  for(const [plat,n] of [['south',2],['north',1]]){
    const p=model.plats[plat];
    for(let q=0;q<n;q++){
      const a=doorA(p,p.boardDoor)+p.queue[q][0],r=rider(state,{plat,a,d:p.queue[q][1],state:'queueing',q,group:state.groups++,phi:p.platSign>0?-Math.PI/2:Math.PI/2});
      r.pref=1.1+.3*unit(r.seed,3);state.riders.push(r);
    }
  }
  // Riders aboard each car, bound for the other terminal.
  for(const [car,dest,n] of [['pcc-1','north',3],['pcc-2','south',2]])
    for(let k=0;k<n;k++)state.riders.push(rider(state,{state:'aboard',car,dest,seat:k}));
  // Two riders who just stepped off each car are on their way out.
  for(const [plat,n] of [['south',2],['north',1]]){
    const p=model.plats[plat];
    for(let k=0;k<n;k++){
      const a=p.terminalA+(p.portalDir*(2+k*1.6)),r=rider(state,{plat,a,d:p.laneOut,state:'leaving',phi:p.portalDir>0?0:Math.PI,path:[[p.portal,p.laneOut]]});
      r.pref=1.2+.2*unit(r.seed,3);state.riders.push(r);
    }
  }
  return state;
}

// ---------- the cars, seen from a platform

function carAt(model,cars,p){
  const al=model.alignment;
  for(const c of cars){
    if(c.mode!=='dwell'||c.leg!==p.departLeg)continue;
    const leg=al.legs[c.leg],at=pathAt(leg.path,c.s);
    if(Math.abs(at.a-p.terminalA)>1)continue;
    const fwd=c.leg==='nb'?1:-1;
    const door=i=>({a:at.a-fwd*DOOR_TABLE[i].lz,half:DOOR_TABLE[i].half});
    const open=c.door>=.98&&(c.phase==='board'||c.phase==='open'&&c.door>=.98);
    const left=c.phase==='board'?c.timer*DT:c.phase==='open'?SERVICE.dwell:0;
    return {car:c,a:at.a,open,left,board:door(p.boardDoor),alight:door(p.alightDoor)};
  }
  return null;
}
function arriving(model,cars,p){
  const al=model.alignment;
  let best=null;
  for(const c of cars){
    if(c.mode!=='run'||c.leg!==p.arriveLeg)continue;
    const leg=al.legs[c.leg],left=leg.s1-c.s;
    if(left<0||left>WATCH_M)continue;
    const front=pathAt(leg.path,Math.min(leg.path.length,c.s+HALF));
    if(!best||left<best.left)best={car:c,left,a:front.a,d:front.d};
  }
  return best;
}

/** True when the viewer cannot see a point: far away, or well behind the view and not close. */
export function hiddenFrom(viewer,x,z){
  if(!viewer)return true;
  const dx=x-viewer.x,dz=z-viewer.z,dist=Math.hypot(dx,dz);
  if(dist>SIGHT_FAR)return true;
  if(dist<SIGHT_NEAR)return false;
  const fx=viewer.fx??Math.sin(viewer.heading),fz=viewer.fz??-Math.cos(viewer.heading),l=Math.hypot(fx,fz)||1;
  const cos=(dx*fx+dz*fz)/(dist*l);
  return Math.acos(clamp(cos,-1,1))>SIGHT_BEHIND;
}

// ---------- motion

function turnToward(r,phi,rate){r.phi=wrap(r.phi+clamp(wrap(phi-r.phi),-rate*DT,rate*DT));}
/**
 * Walk toward (ta, td) in the frame; true on arrival. A walker gives way to anyone standing
 * straight ahead and to walkers with priority (lower id) ahead, keeping 0.52 m between centres.
 * On the final metre to its own spot it does not wait (it squeezes into its place).
 */
function walk(r,ta,td,others,speed=r.pref,final=false){
  const da=ta-r.a,dd=td-r.d,dist=Math.hypot(da,dd);
  if(dist<.03){r.a=ta;r.d=td;r.v=0;return true;}
  const dir=Math.atan2(dd,da);
  turnToward(r,dir,TURN_WALK);
  // Walk mostly the way the body faces: a sharp turn is taken almost on the spot.
  const along=Math.max(0,Math.cos(wrap(dir-r.phi)));
  let want=Math.min(speed,Math.sqrt(2*ACCEL*dist)+.05)*(.25+.75*along);
  let block=null;
  const ua=da/dist,ud=dd/dist;
  if(!(final&&dist<1)){
    for(const o of others){
      if(o===r||o.plat!==r.plat||!o.onPlatform)continue;
      const oa=o.a-r.a,od=o.d-r.d,gap=Math.hypot(oa,od);
      if(gap>1.2||gap<1e-6)continue;
      const ahead=(oa*ua+od*ud)/gap,lateral=Math.abs(oa*ud-od*ua);
      // A standing body 0.3 m or more to the side is squeezed past (shoulders turned).
      if(ahead<.5||lateral>.5||o.v<.05&&lateral>=.3)continue;
      if(o.v<.05||o.id<r.id){
        const room=gap-.52;
        if(room<=0){want=0;block=o;}else want=Math.min(want,room/DT*.5);
      }
    }
  }
  r.wait=block?(r.wait??0)+1:0;
  r.v=Math.min(want,r.v+ACCEL*DT);
  const step=Math.min(dist,r.v*DT);
  r.a+=ua*step;r.d+=ud*step;
  // Blocked for half a second: step aside, away from the one in the way.
  if(block&&r.wait*DT>.5){
    const side=Math.sign((block.a-r.a)*ud-(block.d-r.d)*ua)||(r.id%2?1:-1),k=.5*DT;
    r.a-=ud*side*k;r.d+=ua*side*k;
  }
  return dist-step<.03;
}
/** Follow r.path (a list of [a, d] waypoints); true when the last one is reached. */
function follow(r,others,speed=r.pref){
  while(r.path.length){
    const [ta,td]=r.path[0],last=r.path.length===1;
    if(!walk(r,ta,td,others,speed,last))return false;
    r.path=r.path.slice(1);
    if(!last)return false;
  }
  return true;
}
function keepIn(model,r){
  const p=model.plats[r.plat];
  r.a=clamp(r.a,p.along[0],p.along[1]);
  r.d=clamp(r.d,p.band[0],p.band[1]);
}

/** Keep clear of the cab: anyone the cab's body (plus 0.7 m) would reach steps away, on the platform. */
function steerClear(model,r,cab){
  if(!cab||!r.onPlatform)return;
  const al=model.alignment,w=al.frameWorld(r.a,r.d);
  const s=Math.sin(cab.heading),c=Math.cos(cab.heading),dx=w.x-cab.x,dz=w.z-cab.z;
  if(Math.abs(dx)>12||Math.abs(dz)>12)return;
  const fwd=dx*s-dz*c,side=dx*c+dz*s,speed=Math.abs(cab.speed??0);
  const hl=(cab.hl??2.2)+.7+Math.min(4,speed*.6),hw=(cab.hw??.95)+.7;
  if(Math.abs(fwd)>hl||Math.abs(side)>hw)return;
  const ex=c*Math.sign(side||1),ez=s*Math.sign(side||1),t=al.frameWorld(r.a,0);
  const ua=ex*t.tx+ez*t.tz,ud=-ex*t.tz+ez*t.tx,push=1.6*DT,a0=r.a,d0=r.d;
  r.a+=ua*push;r.d+=ud*push;keepIn(model,r);
  // No room across the platform (a cab on the strip itself): step away along the cab instead.
  if(Math.hypot(r.a-a0,r.d-d0)<push*.5){
    const lx=s*Math.sign(fwd||1),lz=-c*Math.sign(fwd||1);
    r.a=a0+(lx*t.tx+lz*t.tz)*push;r.d=d0+(-lx*t.tz+lz*t.tx)*push;keepIn(model,r);
  }
  r.startle=Math.round(1.5/DT);r.v=1.6;
}

// ---------- one tick

/** Where a leaver waits at an access end: the cluster first (near end), then a line along the lane. */
function waitSpot(p,exit,i){
  if(exit!=='far'&&i<p.cluster.length)return p.cluster[i].slice();
  const end=exit==='far'?p.far.portal:p.portal,dir=exit==='far'?p.far.dir:p.portalDir;
  const j=exit==='far'?i:i-p.cluster.length;
  return [end-dir*.75*(j+1),exit==='far'?p.far.laneOut:p.laneOut];
}
const queueSpot=(p,q,doorPos)=>[doorPos+p.queue[clamp(q,0,p.queue.length-1)][0],p.queue[clamp(q,0,p.queue.length-1)][1]];
const lookAtTrack=p=>p.platSign>0?-Math.PI/2:Math.PI/2;

/**
 * input: { cars: streetcar state.cars, cab: {x,z,heading,speed}, viewer: {x,z,heading} or {x,z,fx,fz} }
 * viewer is the camera (or the cab when there is none): spawns and removals happen only where it cannot see.
 */
export function stepRiders(model,state,input={}){
  const {cars=[],cab=null}=input,viewer=input.viewer??cab;
  const s={...state,tick:state.tick+1,lastAlight:{...state.lastAlight},seen:{...state.seen},nextSpawn:{...state.nextSpawn},
    riders:state.riders.map(r=>({...r,path:r.path?r.path.map(w=>[...w]):[]}))};
  const live=s.riders;
  const inCorridor=r=>r.state==='boarding'||r.state==='alighting';
  for(const r of live)r.onPlatform=r.plat!==null&&r.state!=='aboard'&&r.state!=='to-alight';
  for(const p of Object.values(model.plats)){
    const here=live.filter(r=>r.plat===p.id),stand=carAt(model,cars,p),coming=arriving(model,cars,p);
    const boardA=stand?stand.board.a:doorA(p,p.boardDoor);
    // A car that has just arrived: its riders bound here get off.
    if(stand){
      const key=stand.car.id+':'+stand.car.trip;
      if(s.seen[p.id]!==key){
        s.seen[p.id]=key;
        for(const r of live)if(r.state==='aboard'&&r.car===stand.car.id&&r.dest===p.id)r.state='to-alight';
        // Some groups are waiting for someone, or simply let this car go.
        for(const r of here)if(r.state==='waiting'&&r.skip>0){r.skip--;r.letPass=key;}
      }
    }
    const corridorBusy=door=>here.some(o=>inCorridor(o)&&Math.abs(o.a-door.a)<door.half+.3);
    if(stand?.open){
      // ---- off first, one at a time through the exit door
      const out=live.filter(r=>r.state==='to-alight'&&r.car===stand.car.id).sort((x,y)=>x.seat-y.seat||x.id-y.id);
      const last=s.lastAlight[p.id]??-1e9;
      if(out.length&&stand.left>PASS_S+.6&&(s.tick-last)*DT>=ALIGHT_GAP&&!corridorBusy(stand.alight)){
        const r=out[0],door=stand.alight;
        r.plat=p.id;r.state='alighting';r.car=null;r.dest=null;r.a=door.a+(unit(r.seed,5)-.5)*.2;r.d=wallD(p)-p.platSign*.6;
        r.phi=-lookAtTrack(p);r.v=0;r.pref=1.1+.3*unit(r.seed,6);r.path=[[r.a,p.edge+p.platSign*.55]];
        s.lastAlight[p.id]=s.tick;here.push(r);
      }
      // ---- on: the nearest waiting riders join the queue while there is time to get in
      const queued=here.filter(r=>r.state==='to-queue'||r.state==='queueing');
      let n=queued.length;
      if(n<p.queue.length){
        const cands=here.filter(r=>r.state==='waiting'&&r.startle<=0&&r.letPass!==stand.car.id+':'+stand.car.trip)
          .map(r=>({r,dist:Math.abs(r.a-queueSpot(p,n,boardA)[0])+Math.abs(r.d-p.queueLane)}))
          .sort((x,y)=>x.dist-y.dist||x.r.id-y.r.id);
        for(const {r,dist} of cands){
          if(n>=p.queue.length)break;
          if(dist/r.pref+1.1*n+PASS_S+.8>stand.left)continue;
          const [qa,qd]=queueSpot(p,n,boardA);
          r.state='to-queue';r.q=n++;r.slot=-1;r.path=[[r.a,p.queueLane],[qa,p.queueLane],[qa,qd]];
        }
      }
    }
    for(const r of here){
      if(r.startle>0)r.startle--;
      switch(r.state){
        case 'boarding':{
          walk(r,boardA,wallD(p)-p.platSign*.62,[],DOOR_SPEED,true);
          if(insetOf(p,r.d)>=HIDE_INSET+.25){
            r.state='aboard';r.plat=null;r.car=r.door;r.dest=p.id==='south'?'north':'south';r.v=0;r.path=[];
            r.seat=live.filter(o=>o!==r&&(o.state==='aboard'||o.state==='to-alight')&&o.car===r.car).length;
          }
          break;
        }
        case 'alighting':{
          if(follow(r,[],DOOR_SPEED)){
            // Out by the near access end, or up the strip when only the far end is out of sight.
            const far=p.far&&!hiddenFrom(viewer,p.portalXZ.x,p.portalXZ.z)&&hiddenFrom(viewer,p.farXZ.x,p.farXZ.z);
            r.state='leaving';r.exit=far?'far':'near';
            r.path=far?[[r.a+p.far.dir*.7,p.far.laneOut],[p.far.portal,p.far.laneOut]]:[[r.a+p.portalDir*.7,p.laneOut],[p.portal,p.laneOut]];
          }
          break;
        }
        case 'to-queue':case 'queueing':{
          if(r.state==='queueing'||!r.path.length){
            r.state='queueing';
            const [qa,qd]=queueSpot(p,r.q,boardA);
            if(walk(r,qa,qd,live,r.pref,true)){
              turnToward(r,r.q===0||!coming?lookAtTrack(p):Math.atan2(coming.d-r.d,coming.a-r.a),TURN_STAND);
              const ahead=here.some(o=>o!==r&&(o.state==='queueing'||o.state==='to-queue')&&o.q===r.q-1);
              if(r.q>0&&!ahead)r.q--;
              else if(r.q===0&&stand?.open&&stand.left>PASS_S+.4&&!corridorBusy(stand.board)){r.state='boarding';r.door=stand.car.id;r.path=[];}
            }
          }else{
            // Re-aim the last two waypoints when a place ahead frees up.
            const ahead=here.some(o=>o!==r&&(o.state==='queueing'||o.state==='to-queue')&&o.q===r.q-1);
            if(r.q>0&&!ahead){r.q--;const [qa,qd]=queueSpot(p,r.q,boardA);r.path=r.path.length>2?[r.path[0],[qa,p.queueLane],[qa,qd]]:[[qa,p.queueLane],[qa,qd]];}
            follow(r,live);
          }
          keepIn(model,r);steerClear(model,r,cab);
          break;
        }
        case 'leaving':{
          if(follow(r,live)){
            const w=model.alignment.frameWorld(r.a,r.d);
            if(hiddenFrom(viewer,w.x,w.z)){r.state='gone';break;}
            // Wait at the access end (for the crossing) until it is out of sight: the cluster, then a line.
            const used=new Set(here.filter(o=>o.state==='crossing-wait'&&o.exit===r.exit).map(o=>o.slot));
            let free=0;while(used.has(free))free++;
            r.state='crossing-wait';r.slot=free;r.path=[waitSpot(p,r.exit,free)];
          }
          keepIn(model,r);steerClear(model,r,cab);
          break;
        }
        case 'crossing-wait':{
          if(follow(r,live)){
            turnToward(r,p.portalDir>0?0:Math.PI,TURN_STAND);
            const w=model.alignment.frameWorld(r.a,r.d);
            if(hiddenFrom(viewer,w.x,w.z))r.state='gone';
          }
          keepIn(model,r);steerClear(model,r,cab);
          break;
        }
        case 'arriving':{
          if(follow(r,live))r.state='waiting';
          keepIn(model,r);steerClear(model,r,cab);
          break;
        }
        case 'waiting':{
          const [sa,sd]=p.slots[r.slot]??[r.a,r.d];
          if(r.startle<=0)walk(r,sa,sd,live,.7,true);
          let face;
          if(coming||stand){
            const t=coming??{a:stand.board.a,d:p.track};
            face=Math.atan2(t.d-r.d,t.a-r.a);
          }else{
            const mates=here.filter(o=>o!==r&&o.group===r.group&&o.state==='waiting');
            if(mates.length){let ma=0,md=0;for(const o of mates){ma+=o.a;md+=o.d;}face=Math.atan2(md/mates.length-r.d,ma/mates.length-r.a);}
            else{
              // Alone: up the line where the next car comes from, with a glance at the track now and then.
              const glance=unit(r.seed^Math.floor(s.tick*DT/7),9)<.3;
              face=glance?lookAtTrack(p):p.watch>0?-.35*p.platSign:Math.PI+.35*p.platSign;
            }
          }
          if(r.v<.05)turnToward(r,face,TURN_STAND);
          keepIn(model,r);steerClear(model,r,cab);
          break;
        }
      }
    }
    // ---- new riders from the access end, only where the viewer cannot see
    const waiting=here.filter(r=>r.state==='waiting'||r.state==='arriving'||r.state==='queueing'||r.state==='to-queue').length;
    const alive=live.filter(r=>r.state!=='gone').length;
    const nearHidden=hiddenFrom(viewer,p.portalXZ.x,p.portalXZ.z),farHidden=!!p.far&&hiddenFrom(viewer,p.farXZ.x,p.farXZ.z);
    if(waiting<p.target&&alive<POOL-3&&s.tick>=s.nextSpawn[p.id]&&(nearHidden||farHidden)){
      const used=new Set(here.filter(r=>r.state==='waiting'||r.state==='arriving').map(r=>r.slot));
      const size=1+Math.floor(unit(s.serial*31+s.tick,11)*3);
      // The group's slots: the first run of free slots with a free slot either side.
      let start=-1;
      for(let i=0;i+size<=p.slots.length&&start<0;i++){
        let ok=true;for(let k=-1;k<=size;k++)if(i+k>=0&&i+k<p.slots.length&&used.has(i+k))ok=false;
        if(ok)start=i;
      }
      // Every member's start, and 2 m on from it, must be out of sight too.
      const src=nearHidden?{portal:p.portal,dir:p.portalDir,lane:p.laneIn}:{portal:p.far.portal,dir:p.far.dir,lane:p.far.laneIn};
      const allHidden=Array.from({length:size},(_,k)=>src.portal-src.dir*(.95*k+2)).every(a=>{const w=model.alignment.frameWorld(a,src.lane);return hiddenFrom(viewer,w.x,w.z);});
      if(start>=0&&allHidden){
        const g=s.groups++;
        for(let k=0;k<size;k++){
          const [sa,sd]=p.slots[start+k];
          const from=src;
          const r=rider(s,{plat:p.id,a:from.portal-from.dir*(.95*k),d:from.lane,state:'arriving',group:g,slot:start+k,
            phi:from.dir>0?Math.PI:0,path:[[sa,from.lane],[sa,sd]]});
          r.pref=1.05+.4*unit(r.seed,3);r.v=r.pref*.8;r.skip=groupSkip(g);r.onPlatform=true;live.push(r);
        }
        s.nextSpawn[p.id]=s.tick+Math.round((3+4*unit(s.serial,12))/DT);
      }
    }
  }
  // ---- bodies never share space: push apart any two closer than SEPARATE (door walkers are not pushed)
  for(const p of Object.values(model.plats)){
    const on=live.filter(r=>r.plat===p.id&&r.state!=='gone'&&r.state!=='aboard'&&r.state!=='to-alight').sort((x,y)=>x.id-y.id);
    for(let i=0;i<on.length;i++)for(let j=i+1;j<on.length;j++){
      const A=on[i],B=on[j],da=B.a-A.a,dd=B.d-A.d,gap=Math.hypot(da,dd);
      if(gap>=SEPARATE)continue;
      const ua=gap>1e-6?da/gap:1,ud=gap>1e-6?dd/gap:0,fixA=inCorridor(A),fixB=inCorridor(B);
      if(fixA&&fixB)continue;
      const need=SEPARATE-gap,wa=fixA?0:fixB?1:.5,wb=1-wa;
      A.a-=ua*need*wa;A.d-=ud*need*wa;B.a+=ua*need*wb;B.d+=ud*need*wb;
      if(!fixA)keepIn(model,A);if(!fixB)keepIn(model,B);
    }
  }
  // ---- riders aboard: a departing car is topped up with through riders (closed doors, opaque body)
  for(const c of cars){
    if(c.mode!=='run'||c.door>0)continue;
    const dest=c.leg==='nb'?'north':'south',on=live.filter(r=>(r.state==='aboard'||r.state==='to-alight')&&r.car===c.id);
    const want=2+(hash(c.trip*7+(c.id==='pcc-1'?1:2))%3);
    if(on.length<want&&live.filter(r=>r.state!=='gone').length<POOL)live.push(rider(s,{state:'aboard',car:c.id,dest,seat:on.length}));
  }
  s.riders=live.filter(r=>r.state!=='gone');
  for(const r of s.riders){delete r.onPlatform;if(r.state==='aboard'||r.state==='to-alight')r.plat=null;}
  return s;
}

// ---------- publishing

const ACTIVITY={waiting:'waiting',arriving:'arriving','to-queue':'queueing',queueing:'queueing',boarding:'boarding',aboard:'aboard',
  'to-alight':'aboard',alighting:'alighting',leaving:'leaving','crossing-wait':'crossing-wait'};

/**
 * Plain people for the renderer. One entry per live rider:
 * {id, x, y (absolute foot height), z, heading (compass), fx, fz (sin h, -cos h), v, role, activity,
 *  visible, chat, platform, car}. Hidden riders (inside a car body) carry visible:false.
 */
export function publishRiders(model,state,cars=[]){
  const al=model.alignment,out=[];
  const coming={};
  for(const p of Object.values(model.plats))coming[p.id]=arriving(model,cars,p);
  for(const r of state.riders){
    let x,z,y,heading,visible=true,activity=ACTIVITY[r.state]??r.state,role;
    if(r.state==='aboard'||r.state==='to-alight'){
      const c=cars.find(k=>k.id===r.car);
      if(!c)continue;
      const pose=carPose(al,c),lz=-HALF+1.6+((r.seat*2.3)%(SPEC.car.length-3.2)),lx=(r.seat%2?-1:1)*.55;
      x=pose.x+Math.cos(pose.heading)*lx-Math.sin(pose.heading)*lz;z=pose.z+Math.sin(pose.heading)*lx+Math.cos(pose.heading)*lz;
      y=pose.y+FLOOR;heading=pose.heading;visible=false;role='rider';
    }else{
      const p=model.plats[r.plat],w=al.frameWorld(r.a,r.d),inset=insetOf(p,r.d);
      x=w.x;z=w.z;heading=wrap(headingOf(w.tx,w.tz)+r.phi);
      const lo=Math.min(p.band[0],p.edge)+.01,hi=Math.max(p.band[1],p.edge)-.01,top=model.platformY(p,r.a,clamp(r.d,lo,hi));
      if(inset>-.45){
        // Door corridor: the step up into the car (rail + 0.42) and its floor (rail + 0.85).
        const rail=al.railTop(r.a,p.track),f=clamp((inset+.45)/1.0,0,1),k=f*f*(3-2*f);
        y=top+(rail+FLOOR-top)*k;
      }else y=top;
      visible=inset<HIDE_INSET;
      role=r.state==='leaving'||r.state==='alighting'||r.state==='crossing-wait'?'alighter':'boarder';
    }
    out.push({id:r.id,x,y,z,heading,fx:Math.sin(heading),fz:-Math.cos(heading),v:r.v,role,activity:coming[r.plat]&&activity==='waiting'?'watching':activity,
      visible,chat:r.state==='waiting'&&!coming[r.plat]&&state.riders.some(o=>o!==r&&o.group===r.group&&o.state==='waiting'),platform:r.plat,car:r.car});
  }
  return out;
}

/** A short digest of the state, for determinism checks. */
export function ridersDigest(state){
  let h=2166136261>>>0;
  const mix=v=>{h=Math.imul(h^(v|0),16777619)>>>0;};
  mix(state.tick);mix(state.serial);
  for(const r of state.riders){mix(r.id);mix(Math.round(r.a*1000));mix(Math.round(r.d*1000));mix(Math.round(r.phi*1000));mix(r.state.length);mix(r.q+1);}
  return h.toString(16).padStart(8,'0');
}
