// The riders waiting in the Hyde and Beach turnaround's queue, as the web game keeps them: the 29 people who
// stand between the queue's rails beyond the cable car line's own first eleven (waterfront/hyde-pier/turnaround.js
// queueRiders), each a park-life figure standing and shifting their weight (park-life/near-crowd.js standingCrowd:
// `alive(stand(e.m.d), t, e.m.seed)`). The game hands them to livingCrowd with a simpler group to stand for them
// from afar (`standingCrowd(group,'Riders waiting near',queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,
// z,heading,seed:52000+i*1223})),queue[4],waiting);`), so on a computer the figures are live while the camera is
// within 110 m of the queue's fifth point, and the simple riders (`riders(ground, queueRiders())`: the cable car
// model's standing person, one size each) stand in their places from further away. Those within 70 m of the camera
// are persons the car can knock over.
//
// The street scenery has neither (its capture never held a rider in the queue): here the figures stand in the
// queue from wherever the headset draws them (TURNAROUND_CROWD.drawM, the headset's own reach), live within 110 m
// as the game's, and held as they last stood beyond it, in the simple riders' places. Not carried: the simple
// riders' own shape past 110 m (the figures stand in for them), and, as for every crowd here, the real bodies near
// the camera and the contact shadows (a computer's).
//
// Word for word (the drift guard pins the lines): turnaround.js queueRiders and the spots it hands standingCrowd; the
// crowd itself (standingCrowd's cast and people(t), livingCrowd's step) is core/standing-crowd.mjs's, which the cable
// car line's waiting lines share. The eye is the cab's, as everywhere here.
import { queue } from '../../waterfront/hyde-pier/turnaround-site.mjs';
import { crowdIds } from './near-crowd.mjs';
import { createStandingCrowd, STANDING_RADIUS_M } from './standing-crowd.mjs';

export const TURNAROUND_CROWD = Object.freeze({
  /** near-crowd.js standingCrowd: `{ centre, radius: 110, far, on }`, the centre turnaround.js gives it (queue[4]). */
  centre: queue[4], radius: STANDING_RADIUS_M,
  /** The headset's own: the queue is drawn while the cab is within this of its centre (the game draws its simple riders from anywhere). */
  drawM: 300,
  /** As a park group: the id after Aquatic Park's (9002), its activity and venue. */
  group: 9003, activity: 'turnaround-queue', venue: 'queue',
});
/** turnaround.js queueRiders, word for word: [x, z, heading] every 1.2 m from 10.5 m to the head of the queue, between the two rails. */
export function queueRiders(line=queue,start=10.5,step=1.2){
  const out=[];let left=start,k=0;
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],l=Math.hypot(b[0]-a[0],b[1]-a[1]),ux=(b[0]-a[0])/l,uz=(b[1]-a[1])/l;
    for(;left<l;left+=step,k++){
      const across=.42+.36*((k*7919%13)/12),jog=((k*104729%11)/10-.5)*.3;
      const x=a[0]+ux*(left+jog)-uz*across,z=a[1]+uz*(left+jog)+ux*across;
      out.push([x,z,Math.atan2(-ux,uz)+((k*31%7)/6-.5)*.9]);
    }
    left-=l;
  }
  return out;
}

/** The spots turnaround.js hands standingCrowd, on the game's ground there (turnaroundSteps: `meshGroundHeight(world,x,z)`). */
export const turnaroundSpots = (ground) => queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,z,heading,seed:52000+i*1223}));

/**
 * The queue's riders. `ground(x, z)`: the game's ground there (the turnaround's own, meshGroundHeight); `floorAt(x, z)`:
 * where a knocked rider lands (main.js stepCrowds' floor); `ids`: the drive's one counter of crowd persons
 * (near-crowd.js's module counter); `lazy`: the headset's spacing of far figures' poses (core/standing-crowd.mjs).
 * The figures stand in for the far riders wherever the cab is within TURNAROUND_CROWD.drawM of the queue.
 */
export function createTurnaroundCrowd({ ground, floorAt = null, ids = crowdIds(), lazy = true }) {
  const { centre, drawM, group, activity, venue } = TURNAROUND_CROWD;
  return createStandingCrowd({ spots: turnaroundSpots(ground), centre, standInM: drawM, floorAt, ids, lazy, group: { id: group, activity, venue } });
}
