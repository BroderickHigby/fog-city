import { doorFor, BOARD, ALIGHT, crossed } from './boarding/script.mjs';
import { DOOR_IN, DOOR_OUT } from './boarding/door-times.mjs';

const EVENTS = { board: BOARD.events, alight: ALIGHT.events, 'door-in': DOOR_IN, 'door-out': DOOR_OUT };

// The board point is the standing person's center outside the swept door. The
// taxi asset exports it in the same space as its wheels (+X right, +Z rear).
export function curbsideDoorPoint(car, local = [1.185, 0, 0.944]) {
  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  return { x: car.x + cos * local[0] - sin * local[2], z: car.z + sin * local[0] + cos * local[2] };
}

export function createPassengerDoor() {
  let fraction = 0, previousTime = 0, previousMode = null;
  return {
    get fraction() { return fraction; },
    reset() { fraction = 0; previousTime = 0; previousMode = null; },
    step(rider) {
      const mode = rider?.state === 'boarding' ? (rider.entryMode ?? 'board') : rider?.state === 'exiting' ? (rider.exitMode ?? 'alight') : null;
      const time = rider?.t ?? 0;
      const before = mode === previousMode ? previousTime : 0;
      fraction = doorFor(mode, time) ?? 0;
      previousMode = mode; previousTime = time;
      if (!mode) return null;
      const events = EVENTS[mode];
      if (crossed(before, time, events.shut)) return 'shut';
      if (crossed(before, time, events.latch)) return 'unlatch';
      return null;
    },
  };
}

// Plan in cab space. A driver who noses in at an angle can put the
// passenger on the far side of the hood or trunk. Use the nearest clear end
// before walking up the passenger side to the rear door.
export function boardingPath(car, person, boardPoint) {
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const local = ({x,z}) => {
    const dx=x-car.x, dz=z-car.z;
    return { x:dx*cos+dz*sin, z:-dx*sin+dz*cos };
  };
  const world = ({x,z}) => ({ x:car.x+cos*x-sin*z, z:car.z+sin*x+cos*z });
  const from=local(person), door=local(curbsideDoorPoint(car,boardPoint));
  const edge=1.38, end=2.7, approach={x:Math.max(edge,door.x+.15), z:door.z};
  const corners=from.x>=edge ? [[approach]]
    : [-end,end].map(z=>from.x<=-edge ? [{x:-edge,z},{x:edge,z},approach] : [{x:edge,z},approach]);
  const crossesBody=(a,b)=>{
    // Intersection with the open interior, so walking along the outside edge is allowed.
    let lo=0,hi=1;
    for(const [start,finish,extent] of [[a.x,b.x,edge-.005],[a.z,b.z,end-.005]]){
      const d=finish-start;
      if(Math.abs(d)<1e-7){if(Math.abs(start)>=extent)return false;}
      else{const u=(-extent-start)/d,v=(extent-start)/d;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));}
    }
    return lo<hi;
  };
  const length=points=>points.reduce((sum,p,i)=>sum+Math.hypot(p.x-(i?points[i-1]:from).x,p.z-(i?points[i-1]:from).z),0);
  const options=corners.filter(points=>{
    let prev=from;
    for(const p of points){if(crossesBody(prev,p))return false;prev=p;}
    return true;
  });
  if(!options.length)return [];
  return options.sort((a,b)=>length(a)-length(b))[0].concat(door).map(world);
}
