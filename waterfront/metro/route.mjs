// Surface portion of the N Judah from the Embarcadero portal to the Caltrain terminal.
// Shape points and stop positions come from the game's SFMTA muni.json snapshot.
import {makePath, pathPoint, projectOnPath, offsetPoint} from '../../src/sim/roads.ts';

const LINE = 'N-in', PORTAL = 's4520', FOURTH = 's5240';
const PLATFORMS = [['Folsom','s4509'],['Brannan','s7447'],['2nd & King','s5236']];
/** What metroRoute reads of muni.json: the start has only these records (load-time/start-transit.mjs). */
export const METRO_RECORDS = { routes: [LINE], stops: [PORTAL, FOURTH, ...PLATFORMS.map(p => p[1])] };

export function metroRoute(muni) {
  const shape = muni.routes.find(r => r.id === LINE)?.paths[0];
  if (!shape) return null;
  // The full inbound route starts by Ocean Beach, where many points also
  // lie south of King Street. Locate the actual station anchors on the shape.
  function closestVertex(stopId) {
    const marker = muni.stops.find(s => s.id === stopId);
    if (!marker) return -1;
    let nearest = Infinity, index = -1;
    shape.forEach(([x,z],i) => {
      const distance = Math.hypot(marker.x-x, marker.z-z);
      if (distance < nearest) { nearest = distance; index = i; }
    });
    return index;
  }
  const portal = closestVertex(PORTAL);
  const fourth = closestVertex(FOURTH);
  if (portal < 0 || fourth <= portal) return null;
  const points = shape.slice(portal, fourth + 1);
  const path = makePath(points.map(p => p[0]), points.map(p => p[1]));
  const stops = [{name:'Embarcadero portal', s:15}];
  for (const [name,id] of PLATFORMS) {
    const stop = muni.stops.find(s => s.id === id);
    if (stop) stops.push({name,s:projectOnPath(path,stop.x,stop.z).s});
  }
  stops.push({name:'4th & King',s:path.len-15});
  return {path, stops};
}

// Track centres converge over a turnout near either terminal so that reversing
// service does not shift a vehicle sideways. The two directions use separate rails.
export function railPoint(path, s, direction, offset = 0) {
  const separation = Math.min(1, Math.max(0, (Math.min(s, path.len-s) - 32) / 42));
  return offsetPoint(path, s, 1.85 * direction * separation + offset);
}
export function trainPose(route, s, direction, ground) {
  const a = railPoint(route.path,s-4.1*direction,direction);
  const b = railPoint(route.path,s+4.1*direction,direction);
  const dx=b.x-a.x, dz=b.z-a.z, length=Math.hypot(dx,dz)||1;
  const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
  return {x,z,y:(ground(a.x,a.z)+ground(b.x,b.z))/2+.23,tx:dx/length,tz:dz/length,
    heading:Math.atan2(dx,-dz), pitch:Math.atan2(ground(b.x,b.z)-ground(a.x,a.z),length)};
}
export function initialService(route) {
  const last=route.stops.length-1;
  return [[1,1],[Math.min(2,last-1),-1]].map(([i,direction],id)=>({
    id, direction, s:route.stops[i].s, speed:0, dwell:4+id*3, target:i+direction, last:route.stops[i].name
  }));
}
export function advanceTrain(train, route, dt, ahead=Infinity) {
  if (train.dwell>0) { train.dwell=Math.max(0,train.dwell-dt); return; }
  const stop=route.stops[train.target];
  const distance=Math.max(0,(stop.s-train.s)*train.direction);
  const limit=Math.min(12.4,Math.sqrt(2*1.55*distance),Math.sqrt(2*2.8*Math.max(0,ahead)));
  train.speed+=Math.sign(limit-train.speed)*Math.min(Math.abs(limit-train.speed),(limit>train.speed?1.05:2.8)*dt);
  train.s+=train.direction*Math.min(distance,Math.max(0,ahead),train.speed*dt);
  if (Math.abs(train.s-stop.s)<.06) {
    train.s=stop.s;
    train.speed=0;
    train.last=stop.name;
    const terminal=train.target===0 || train.target===route.stops.length-1;
    train.dwell=terminal?18:9;
    if (terminal) train.direction*=-1;
    train.target+=train.direction;
  }
}

export function vehicleClearance(train, route, cab, traffic) {
  const origin=pathPoint(route.path,train.s);
  let ahead=Infinity;
  for (const vehicle of [cab,...traffic]) {
    const v = vehicle?.state ?? vehicle;
    if (!v || Math.hypot(v.x-origin.x,v.z-origin.z)>105) continue;
    const q=projectOnPath(route.path,v.x,v.z);
    const distance=(q.s-train.s)*train.direction;
    if (distance<0 || distance>95) continue;
    const rail=railPoint(route.path,q.s,train.direction);
    if (Math.hypot(rail.x-v.x,rail.z-v.z)<2.6) ahead=Math.min(ahead,Math.max(0,distance-17));
  }
  return ahead;
}
