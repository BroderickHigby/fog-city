// Where streetcar riders may stand and walk. Pure and deterministic: no three.js, DOM or clock.
//
// Both platforms are described in the streetcar's own frame (alignment.mjs): "a" metres along the
// northbound Embarcadero centreline, "d" metres to its right (the median is negative). Every
// number is measured against shipped geometry, see README.md "Geometry":
//  - Ferry Building ('south'): the northbound median curb strip (curbs.mjs: kerb line at d = -7.35,
//    2.35 m of stone to d = -9.70, top 0.385 m above the collider ground). Traffic is east of it
//    (d > -7.35); the northbound track's car body is 0.33 m west of its edge.
//  - Washington St ('north'): the boarding island (layout.mjs: a 363 to 383, d -16.25 to -18.75,
//    0.16 m above the trackway slab). The southbound car body is 0.08 m east of its edge; median
//    paving, not a carriageway, lies west of it (the southbound Embarcadero starts near d = -23).
//
// The car's doors are the right-hand doors of model.js DOORS (front right, centre right). A car
// standing at either terminal has its platform on its right (index.js draws those doors open).
import {SPEC,LAYOUT} from '../layout.mjs';
import {CURB_HEIGHT,stoneTopIn} from '../../curbs.mjs';

const C=SPEC.car,HW=C.width/2,K=(C.length-.30)/14;
/** model.js DOORS[0] (front right) and DOORS[1] (centre right): opening centre (model z) and half width. */
export const DOOR_TABLE=Object.freeze([Object.freeze({lz:-4.70*K,half:.60*K}),Object.freeze({lz:0,half:.62*K})]);
/** A walker's body radius (shoulders), metres. */
export const BODY_R=.25;
/** A body whose centre is this far inside the car's side wall is entirely within the body. */
export const HIDE_INSET=.32;
/** Inside the car: the floor above the rail top (layout.mjs SPEC.car.floor). */
export const FLOOR=C.floor;
/** The island's drawn top above the rail-top surface (track-view.js: slab lift then the island height). */
export const ISLAND_TOP=LAYOUT.island.height-(SPEC.railLift-SPEC.slabLift);
/** Stone top above the collider ground (curbs.mjs CURB_BASE_LIFT + CURB_HEIGHT). */
export const STRIP_TOP=.225+CURB_HEIGHT;

const row=(a0,step,count,d)=>Array.from({length:count},(_,i)=>[+(a0+i*step).toFixed(3),d]);

/**
 * Each platform. Lanes and slots are (a, d). `band` is the lateral range a body centre keeps
 * while it is on the platform: 0.45 m from a traffic face, 0.40 m from the track edge. Only a
 * rider crossing an open door's corridor goes past `band` toward the track.
 */
export const PLATFORMS=Object.freeze({
  south:Object.freeze({
    id:'south',name:'Ferry Building',kind:'strip',terminalA:LAYOUT.terminals.south.a,
    departLeg:'nb',arriveLeg:'sb',track:LAYOUT.nb,platSign:1,
    edge:LAYOUT.nb+HW+.33,                          // -9.70: the strip's track face
    band:Object.freeze([-9.30,-7.80]),along:Object.freeze([87,232]),
    boardDoor:0,alightDoor:1,
    laneIn:-7.82,laneOut:-8.36,queueLane:-8.36,portal:96,portalDir:-1,watch:1,
    // A second access point 75 m up the strip, out of sight from the cab's start (route metre 24):
    // riders walk in on the out lane and leave on the in lane.
    far:Object.freeze({portal:230,dir:1,laneIn:-8.36,laneOut:-7.82}),
    queue:Object.freeze([[0,-9.28],[.80,-9.20],[1.55,-9.20],[2.30,-9.20],[3.05,-9.20]]), // a offsets from the door, d
    slots:Object.freeze([...row(159.2,.8,10,-8.90),...row(159.6,.8,10,-9.28)].sort((p,q)=>p[0]-q[0])),
    cluster:Object.freeze([...row(89.0,.8,4,-8.55),...row(89.4,.8,4,-9.10)]),
    target:11,
  }),
  north:Object.freeze({
    id:'north',name:'Washington St',kind:'island',terminalA:LAYOUT.terminals.north.a,
    departLeg:'sb',arriveLeg:'nb',track:LAYOUT.sb,platSign:-1,
    edge:LAYOUT.island.inner,                       // -16.25
    band:Object.freeze([-18.30,-16.65]),along:Object.freeze([363.9,382.1]),
    boardDoor:1,alightDoor:0,
    // Lanes are one-way and never cross: leavers walk north on the back lane; arrivals and
    // riders going for the door walk south on the middle lane, then step toward the track.
    laneIn:-17.64,laneOut:-18.22,queueLane:-17.64,portal:381.6,portalDir:1,watch:-1,far:null,
    queue:Object.freeze([[0,-16.67],[.80,-16.85],[1.60,-16.85],[2.40,-16.85],[3.10,-16.85]]),
    slots:Object.freeze([...row(375.9,.8,4,-16.75),...row(376.3,.8,4,-17.15)].sort((p,q)=>p[0]-q[0])),
    cluster:Object.freeze([...row(379.8,.75,3,-16.80),...row(380.15,.75,3,-17.30)]),
    target:6,
  }),
});

/** Model-z door centre to frame a, for a car standing at the platform (departure leg heading). */
export const doorA=(p,i,carA=p.terminalA)=>carA-(p.departLeg==='nb'?1:-1)*DOOR_TABLE[i].lz;
/** The car's side wall on the platform side (d), for a platform. */
export const wallD=p=>p.track+p.platSign*HW;
/** How far a point at d is inside the car's side wall (negative outside, on the platform side). */
export const insetOf=(p,d)=>p.platSign*(wallD(p)-d);

/**
 * Absolute stone top of the drawn curb strips at (x, z), or null off the stone. Same formula as
 * curbs.mjs curbGeometry (each segment's top is linear between its kerb and outer samples).
 */
export function stoneTop(segments){
  const CELL=8,grid=new Map(),key=(x,z)=>Math.floor(x/CELL)+','+Math.floor(z/CELL);
  for(const seg of segments){
    const xs=[seg.a.x,seg.b.x,seg.a.x+seg.a.nx*seg.width,seg.b.x+seg.b.nx*seg.width],zs=[seg.a.z,seg.b.z,seg.a.z+seg.a.nz*seg.width,seg.b.z+seg.b.nz*seg.width];
    for(let i=Math.floor(Math.min(...xs)/CELL);i<=Math.floor(Math.max(...xs)/CELL);i++)
      for(let j=Math.floor(Math.min(...zs)/CELL);j<=Math.floor(Math.max(...zs)/CELL);j++){
        const k=i+','+j,bin=grid.get(k);if(bin)bin.push(seg);else grid.set(k,[seg]);
      }
  }
  return (x,z)=>stoneTopIn(grid.get(key(x,z)),x,z);
}
