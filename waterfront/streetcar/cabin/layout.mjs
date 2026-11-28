// The streetcar's passenger cabin, as numbers: the floor, the door thresholds, the seats and
// the places riders stand. Pure and deterministic (no three.js, DOM or clock), so the seat
// layout, the pose solve and the furnishing geometry all read the same values.
//
// Car frame (model.js): metres, origin on the rail top under the car centre, forward -z,
// right +x, up +y. The floor is SPEC.car.floor (0.85) above the rail. The doors are model.js
// DOORS: front right, centre right, centre left, rear left (the layout is the same from
// either end, because the car is turned to change ends).
import {SPEC} from '../layout.mjs';

const C=SPEC.car,K=(C.length-.30)/14;
export const FLOOR=C.floor;
/** Inside face of the side wall (the shell is about 6 cm thick, lined inside). */
export const WALL_IN=C.width/2-.075;
/** The flat ceiling, its coves and the roof over the aisle (above the floor). */
export const CEILING_Y=2.48;
/** Door openings (same numbers as model.js DOORS, which index.js passes in). */
export const DOOR_Z=Object.freeze([[-5.30*K,-4.10*K,1],[-.62*K,.62*K,1],[-.62*K,.62*K,-1],[4.10*K,5.30*K,-1]]);
/** The step well: the doorway's sill (the door leaf's foot), one intermediate tread, the floor. */
export const STEPS=Object.freeze({sill:.42,tread:.635,floor:FLOOR,depth:.26});
/** The operator's end: no seats past this |z|, a low partition at it on the left of the aisle. */
export const OPERATOR_Z=5.80;

/**
 * One transverse seat, in its own frame: floor at y = 0, the sitter faces -z, x = 0 is the
 * seat's centre line and z = 0 its cushion's front edge. The pose solve sits every character
 * on this shape; furnish.js draws exactly this shape.
 */
export const SEAT=Object.freeze({
  width:.44,                    // one place (a pair is 0.88 m)
  cushionY:.41,                 // top of the cushion at its front edge
  cushionRise:.02,              // the cushion falls this much toward the back (a slight dish)
  depth:.43,                    // front edge to the seat back's face at cushion height
  backRecline:.14,              // rad: the back leans away from the sitter as it rises
  backTop:.98,                  // top of the seat back above the floor
  backThick:.06,
  /** The sitter's soles stay in front of this (the pedestal and the rider ahead's seat back are behind it). */
  footZ:-.12,
});
/** z of the seat back's face (seat frame) at height y above the floor. */
export const seatBackZ=y=>SEAT.depth+Math.max(0,y-SEAT.cushionY)*Math.tan(SEAT.backRecline);
/** Cushion top (seat frame) at depth z (0 = front edge). */
export const cushionTopAt=z=>SEAT.cushionY-SEAT.cushionRise*Math.min(1,Math.max(0,z/SEAT.depth));

/** Seat pitch: front edge to front edge of the next row (knee room 0.34 m: the longest thighs measured reach 0.30 m). */
export const PITCH=.84;
/** Seat place centres across the car: window and aisle, each side. The aisle is 0.62 m. */
export const PLACE_X=Object.freeze([WALL_IN-.04-SEAT.width/2,WALL_IN-.04-SEAT.width*1.5]);

const doorFree=(side,z0,z1)=>!DOOR_Z.some(([a,b,s])=>s===side&&z1>a-.12&&z0<b+.12);

/**
 * Every seat place in the car frame: {i, x, z (cushion front edge), facing (-1: the sitter
 * faces -z, +1: faces +z), side, window}. Rows face the nearer end: a car changes ends by
 * turning, so half the riders always face the way it goes. Rows stop clear of each door's
 * vestibule and of the operator's end.
 */
export function seatPlaces(){
  const out=[];
  for(const side of [1,-1])for(const facing of [-1,1]){
    // Rows from the centre vestibule toward the end the row faces.
    const start=.95;
    for(let r=0;;r++){
      const front=facing*(start+r*PITCH+SEAT.depth+.06);   // cushion front edge, toward the end
      const back=front-facing*(SEAT.depth+SEAT.backThick+.08);
      const z0=Math.min(front,back)-(facing<0?.30:0),z1=Math.max(front,back)+(facing>0?.30:0);
      if(Math.max(Math.abs(z0),Math.abs(z1))>OPERATOR_Z-.05)break;
      if(!doorFree(side,z0,z1))continue;
      for(const [k,x] of PLACE_X.entries())out.push({i:out.length,x:side*x,z:front,facing,side,window:k===0});
    }
  }
  return out;
}
export const SEATS=Object.freeze(seatPlaces().map(Object.freeze));

/** Door table entry k (index into DOOR_Z) in the car frame: centre z, half width, side. */
export const doorOf=k=>{const [z0,z1,side]=DOOR_Z[k];return {z:(z0+z1)/2,half:(z1-z0)/2,side,k};};
/** The doors a car standing at the platform opens (model.js / index.js: the right-hand doors). */
export const OPEN_DOORS=Object.freeze([0,1]);

const fract=v=>v-Math.floor(v);
function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}

/**
 * A free seat for a rider, stable for its id: the nearest free place to the door it came in
 * by, with a small id-based preference (window, facing) so riders spread out like people do.
 * taken: Set of seat indices in use in this car. door: DOOR_Z index or null (aboard at start).
 */
export function chooseSeat(id,taken,door=null){
  const from=door==null?null:doorOf(door);
  let best=null,bestCost=Infinity;
  const u=hash(id*2654435761)/4294967296;
  for(const s of SEATS){
    if(taken.has(s.i))continue;
    // Prefer a row with nobody in it: a person sits next to a stranger only when they must.
    const mate=SEATS.find(o=>o!==s&&o.z===s.z&&Math.sign(o.x)===Math.sign(s.x));
    const crowded=mate&&taken.has(mate.i)?3.2:0;
    const walk=from?Math.abs(s.z-from.z)+.6*Math.abs(s.x-from.side*.3):Math.abs(fract(u*7.13+s.i*.618)-.5)*14;
    const taste=(s.window?0:.8)+(fract(u*3.7+s.i*.37)*1.6);
    const cost=walk+crowded+taste;
    if(cost<bestCost){bestCost=cost;best=s;}
  }
  return best;
}

/** Where a rider stands just inside a door (car frame): on the floor, a step in from the top tread. */
export function insideDoor(k,lateral=0){
  const d=doorOf(k);
  return {x:d.side*(WALL_IN-STEPS.depth*2-.30),z:d.z+lateral,heading:d.side>0?-Math.PI/2:Math.PI/2};
}
/** The aisle point beside a seat (car frame), where a rider stands to sit down or after getting up. */
export function aisleBeside(s){return {x:Math.sign(s.x)*.18,z:s.z+s.facing*SEAT.depth*.5};}
