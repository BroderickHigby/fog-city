// Who is inside which streetcar, and where: the render-side half of the riders (riders/ owns the
// simulation and is not touched). Pure: no three.js, DOM or clock; time comes in as dt.
//
// riders/riders.mjs publishRiders() hides a rider (visible:false) from 0.32 m inside the car's
// wall while it boards or alights, and the whole time it is aboard. This module takes those
// hidden riders and gives each a body inside the car:
//  - in the doorway (boarding or alighting, still hidden): standing at its published position,
//    which already climbs the steps (riders.mjs: rail + 0.42 to rail + 0.85);
//  - just aboard: standing inside the door it came in by, then down the aisle to a free seat;
//  - aboard: seated, on a seat chosen once (stable for its id) among the free seats;
//  - when its car arrives at a terminal (run -> dwell), every rider then aboard gets off there
//    (each car runs terminal to terminal): it gets up and queues in the aisle for the exit door.
//    The first in line stands exactly where riders.mjs starts its alighting walk, so the
//    hand-over to the promenade's walker is seamless.
// A rider is drawn by the cabin only while publishRiders marks it hidden, so there is never an
// inside and an outside twin of one id. Its character is characterFor(id, 8) of the promenade's
// NEAR_FILES (the caller resolves it), the same person that walked to the door.
import {SPEC} from '../layout.mjs';
import {PLATFORMS} from '../riders/platforms.mjs';
import {FLOOR,SEATS,SEAT,DOOR_Z,doorOf,chooseSeat} from './layout.mjs';

const HW=SPEC.car.width/2;
/** riders.mjs: a boarder turns 'aboard' 0.57 m inside the wall; an alighter starts 0.60 m inside. */
export const BOARD_DONE_INSET=.57,ALIGHT_START_INSET=.60;
export const WALK=1.05,TURN=4.5,QUEUE_GAP=.62,PAUSE_AT_DOOR=.35,GET_UP=.35;
/** Riders on their feet waiting for the exit door at once (the rest wait seated). */
export const STANDING_LINE=2;

const wrap=a=>{a%=2*Math.PI;return a>Math.PI?a-2*Math.PI:a<-Math.PI?a+2*Math.PI:a;};
/** World (x, z) to the car frame of a pose {x, z, heading}. */
export function toLocal(pose,x,z){
  const dx=x-pose.x,dz=z-pose.z,c=Math.cos(pose.heading),s=Math.sin(pose.heading);
  return {x:dx*c+dz*s,z:-dx*s+dz*c};
}
/** Car-frame yaw (rotation.y) that turns a -z facing body toward (dx, dz). */
export const yawToward=(dx,dz)=>Math.atan2(-dx,-dz);
/** Exit door (DOOR_Z index) at the platform where a car dwells: its departure leg names it. */
export const exitDoor=car=>(car.leg==='nb'?PLATFORMS.south:PLATFORMS.north).alightDoor;

function nearestDoor(local){
  let best=0,d=Infinity;
  DOOR_Z.forEach(([z0,z1,side],k)=>{const e=Math.abs((z0+z1)/2-local.z)+(Math.sign(local.x)===side?0:5);if(e<d){d=e;best=k;}});
  return best;
}
/** Where a rider stands to queue for door k: q = 0 at the riders.mjs start point, then up the aisle. */
export function queueSpot(k,q){
  const d=doorOf(k),toward=-Math.sign(d.z)||1;
  if(q===0)return {x:d.side*(HW-ALIGHT_START_INSET),z:d.z};
  return {x:d.side*.12,z:d.z+toward*(.35+QUEUE_GAP*(q-1))};
}
const aisleX=(id,side)=>side*(.06+.05*((id*7)%3)/2);

/**
 * createAboard(): the inside state, kept across frames.
 * update(people, cars, poses, dt) with publishRiders' people, the streetcar state.cars and
 * carPose() of each car (same order). Returns the bodies to draw:
 *   {id, pose:'seated'|'standing', car:index|null, x, y, z, yaw}   (car-frame when car != null:
 *   x/z on the floor plane, y above the rail top, yaw = rotation.y; world when car == null:
 *   y absolute, yaw = -heading)
 */
export function createAboard(){
  const riders=new Map(),lastMode=new Map();
  let stats={seated:0,standing:0,corridor:0};
  function walkTo(r,target,dt){
    const dx=target.x-r.x,dz=target.z-r.z,dist=Math.hypot(dx,dz);
    if(dist<.02){r.x=target.x;r.z=target.z;r.moving=false;return true;}
    const want=yawToward(dx,dz),turn=wrap(want-r.yaw);
    r.yaw=wrap(r.yaw+Math.max(-TURN*dt,Math.min(TURN*dt,turn)));
    // A sharp turn is taken almost on the spot.
    const step=Math.min(dist,WALK*dt*(.3+.7*Math.max(0,Math.cos(turn))));
    r.x+=dx/dist*step;r.z+=dz/dist*step;r.moving=true;
    return dist-step<.02;
  }
  function follow(r,dt){
    while(r.path.length){
      if(!walkTo(r,r.path[0],dt))return false;
      r.path.shift();
    }
    return true;
  }
  function update(people,cars,poses,dt){
    const out=[],seen=new Set(),byCar=new Map(cars.map((c,i)=>[c.id,i]));
    // A car that has just arrived: everyone aboard gets off here.
    cars.forEach(c=>{
      const was=lastMode.get(c.id);lastMode.set(c.id,c.mode);
      if(was==='run'&&c.mode==='dwell'){
        const k=exitDoor(c),out=[...riders.values()].filter(r=>r.car===c.id&&(r.phase==='seated'||r.phase==='entering')).sort((a,b)=>a.id-b.id);
        out.forEach((r,n)=>{r.phase='leaving';r.exit=k;r.wait=GET_UP*(1+n*.8);r.path=[];});
      }
    });
    const taken=new Map();
    for(const r of riders.values())if(r.seat){if(!taken.has(r.car))taken.set(r.car,new Set());taken.get(r.car).add(r.seat.i);}
    for(const p of people){
      if(p.visible!==false)continue;
      seen.add(p.id);
      let r=riders.get(p.id);
      if(p.activity==='boarding'||p.activity==='alighting'){
        // In the doorway: the published position is the truth (it climbs the steps).
        let ci=-1,best=12;
        poses.forEach((q,i)=>{const d=Math.hypot(q.x-p.x,q.z-p.z);if(d<best){best=d;ci=i;}});
        const local=ci>=0?toLocal(poses[ci],p.x,p.z):null;
        if(!r){r={id:p.id};riders.set(p.id,r);}
        Object.assign(r,{phase:'corridor',car:ci>=0?cars[ci].id:null,door:local?nearestDoor(local):null,seat:null,path:[],local,activity:p.activity});
        out.push({id:p.id,pose:'standing',car:null,x:p.x,y:p.y,z:p.z,yaw:-p.heading});
        continue;
      }
      if(p.activity!=='aboard')continue;
      const ci=byCar.get(p.car);
      if(ci===undefined)continue;
      if(!taken.has(p.car))taken.set(p.car,new Set());
      const used=taken.get(p.car);
      if(!r||r.car!==p.car||r.phase==='corridor'&&r.door==null){
        // First seen aboard (the opening, or a through rider topped up while the doors were shut).
        const seat=chooseSeat(p.id,used,null);
        r={id:p.id,car:p.car,phase:'seated',seat,x:seat?.x??0,z:seat?.z??0,yaw:0,path:[]};
        riders.set(p.id,r);if(seat)used.add(seat.i);
      }else if(r.phase==='corridor'){
        // Just stepped in: from riders.mjs's last boarding point, along the aisle to a seat.
        const d=doorOf(r.door),seat=chooseSeat(p.id,used,r.door);
        if(seat)used.add(seat.i);
        const ax=aisleX(p.id,Math.sign(seat?.x??1)),az=seat?seat.z+seat.facing*SEAT.depth*.35:d.z;
        Object.assign(r,{phase:'entering',seat,x:d.side*(HW-BOARD_DONE_INSET),z:d.z,yaw:yawToward(-d.side,0),wait:PAUSE_AT_DOOR,
          path:[{x:ax,z:d.z+(Math.sign(az-d.z)||1)*.25},{x:ax,z:az}]});
      }
      if(r.phase==='entering'){
        if(r.wait>0)r.wait-=dt;
        else if(follow(r,dt)){r.phase='seated';r.moving=false;}
      }else if(r.phase==='leaving'){
        if(r.wait>0){r.wait-=dt;}
        else if(r.up||r.seat){
          // Only the next two to get off stand up: anyone standing behind the low window head
          // shows only a body, so the rest stay seated until their turn comes.
          const order=[...riders.values()].filter(o=>o.car===p.car&&o.phase==='leaving'&&o.exit===r.exit).sort((a,b)=>a.id-b.id);
          const rank=order.indexOf(r);
          if(r.seat&&r.path.length===0&&!r.up&&rank<=STANDING_LINE-1){
            // Up out of the seat into the aisle, facing the door.
            r.up=true;r.x=aisleX(p.id,Math.sign(r.seat.x));r.z=r.seat.z+r.seat.facing*SEAT.depth*.35;
            r.yaw=yawToward(0,doorOf(r.exit).z-r.z);
          }
          if(r.up){
            // While the one ahead is still in the doorway (riders.mjs walks it out), the line waits a place back.
            const d0=doorOf(r.exit),busy=[...riders.values()].some(o=>o.phase==='corridor'&&o.activity==='alighting'&&o.car===p.car&&o.door===r.exit&&o.local&&Math.abs(o.local.z-d0.z)<1.2&&d0.side*o.local.x<HW-.05);
            const line=order.filter(o=>o.up),q=line.indexOf(r)+(busy?1:0),spot=queueSpot(r.exit,Math.max(0,q));
            const d=doorOf(r.exit);
            // A new place in the line (or the first one): a path to it, set once per change.
            if(!r.target||Math.hypot(r.target.x-spot.x,r.target.z-spot.z)>.01){
              r.target=spot;
              r.path=q===0?[{x:aisleX(p.id,d.side),z:d.z},spot]:[{x:spot.x,z:r.z},spot];
              if(Math.hypot(r.x-spot.x,r.z-spot.z)<.6)r.path=[spot];
            }
            if(follow(r,dt)&&q===0)r.yaw=yawToward(d.side,0);
          }
        }
      }
      const seated=r.phase==='seated'||r.phase==='leaving'&&!r.up;
      if(seated&&r.seat)out.push({id:p.id,pose:'seated',car:ci,x:r.seat.x,y:FLOOR,z:r.seat.z,yaw:r.seat.facing<0?0:Math.PI,seat:r.seat.i});
      else if(!seated)out.push({id:p.id,pose:'standing',car:ci,x:r.x,y:FLOOR,z:r.z,yaw:r.yaw,moving:!!r.moving});
    }
    for(const id of [...riders.keys()])if(!seen.has(id))riders.delete(id);
    stats={seated:out.filter(o=>o.pose==='seated').length,standing:out.filter(o=>o.pose==='standing'&&o.car!==null).length,corridor:out.filter(o=>o.car===null).length};
    return out;
  }
  return {update,riders,get stats(){return stats;},reset(){riders.clear();lastMode.clear();}};
}
export {SEATS};
