import { CAR } from '../src/sim/car.ts';
import { boxBlocked } from '../src/sim/collide.ts';
import { groundWater, pointInPolygon } from '../src/sim/world.ts';
import { inCorridor, onWater, wallsNear } from '../src/sim/boundary.ts';
import palace from './palace/site.json' with {type:'json'};

export const LAGOON_LEVEL = 1.65;
export const RESPAWN_DISTANCE = 12.192;
const burstDuration = 1.05, flashPeriod = .34;

export function waterLevel(world, x, z, deckAt) {
  if (x >= -4849 && x <= -4688 && z >= -972 && z <= -704) {
    return pointInPolygon(x,z,palace.shore) && !palace.islands.some(ring=>pointInPolygon(x,z,ring)) ? LAGOON_LEVEL : null;
  }
  const walls = world.walls;
  const masked = groundWater(world,x,z);
  if (!masked && !wallsNearShore(walls,x,z)) return null;
  if (walls && (inCorridor(walls,x,z) || !onWater(walls.shore,x,z))) return null;
  return deckAt(x,z) == null ? 0 : null;
}

function wallsNearShore(walls,x,z) {
  return walls && wallsNear(walls,x,z,4).some(index=>walls.segments[index].kind==='shore' || walls.segments[index].kind==='water');
}

// Sweep the leading bumper before collision resolution stops it at a shoreline wall.
export function waterEntry(car,dt,levelAt) {
  const f = Math.sin(car.heading), g = -Math.cos(car.heading);
  const vx=car.speed*f-(car.lateral??0)*g, vz=car.speed*g+(car.lateral??0)*f;
  const direction = Math.sign(vx*f + vz*g) || Math.sign(car.speed) || 1;
  if (Math.hypot(vx,vz)<.1 && car.grounded) return null;
  const nose = direction*(CAR.halfLength+.14);
  for (const side of [0,-CAR.halfWidth,CAR.halfWidth]) {
    const x=car.x+vx*dt+f*nose-g*side, z=car.z+vz*dt+g*nose+f*side;
    const level=levelAt(x,z);
    if (level!=null && car.y <= level+(car.grounded ? 4.5 : .6)) return {x,z,y:level,heading:car.heading, direction};
  }
  return null;
}

export function respawnNearWater(hit,clearPose) {
  const inland=hit.heading+(hit.direction===1 ? Math.PI : 0);
  for(const radius of [RESPAWN_DISTANCE,15,19,8,26]) {
    for(const degrees of [0,22.5,-22.5,45,-45,67.5,-67.5,90,-90,112.5,-112.5,135,-135,157.5,-157.5,180]) {
      const heading=inland+degrees*Math.PI/180;
      const pose=clearPose(hit.x+radius*Math.sin(heading),hit.z-radius*Math.cos(heading),heading);
      if(pose) return pose;
    }
  }
  return null;
}

/**
 * Where the cab comes back after a crash into the water: the first clear pose inland (respawnNearWater), or with a
 * fare on a street lane (`street()`: recovery.mjs recoveryPose), so the fare goes on from the street and not from a
 * shore lawn behind a row of parked cars (taximeter.mjs chargeWaterCrash). Either way the other is the fallback.
 */
export function crashSpawn(hit,clearPose,street,onFare) {
  return (onFare ? street() : null) ?? respawnNearWater(hit,clearPose) ?? (onFare ? null : street());
}

export function dryCabPose(world,ground,levelAt,nearby,x,z,heading) {
  const y=ground(x,z), f=Math.sin(heading),g=-Math.cos(heading);
  for(const along of [-2.3,0,2.3,4]) for(const side of [-1.05,1.05]) {
    const px=x+f*along-g*side, pz=z+g*along+f*side;
    if(levelAt(px,pz)!=null || Math.abs(ground(px,pz)-y)>1.05) return null;
  }
  const pose={x,y,z,heading};
  const box={...pose,hl:CAR.halfLength,hw:CAR.halfWidth+.1};
  return Number.isFinite(y) && !boxBlocked(world,box,y+.15,nearby(pose),y+CAR.bodyHeight) ? pose : null;
}

export function createWaterCrash() {
  let event=null, age=0, returned=false, serial=0;
  function begin(hit,spawn) { if(event||!spawn)return false; event={hit,spawn,id:++serial};age=0;returned=false;return true; }
  function advance(dt) {
    if(!event)return null;
    age+=dt;
    if(!returned && age>=burstDuration) {returned=true;return event.spawn;}
    if(age>=burstDuration+3*flashPeriod) event=null;
    return null;
  }
  function info() {
    const flashAge=Math.max(0,age-burstDuration);
    const flash=event && returned ? Math.min(3,1+Math.floor(flashAge/flashPeriod)) : 0;
    return {event,age,phase:!event?'driving':returned?'flashing':'burst',flash,
      visible:!event || returned && flashAge%flashPeriod<flashPeriod*.56};
  }
  return {begin,advance,info,reset(){event=null;age=0;returned=false;}};
}
