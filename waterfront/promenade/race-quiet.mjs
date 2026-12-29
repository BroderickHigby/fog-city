// The first seconds of a race build streets, warm 24 cars and draw the grid: the extra people of the busy sidewalks
// (`w.busy`) wait until that is over. Nobody comes or goes in the player's view: a person leaves only from beyond the
// drawing distance, or when the car is put on the grid behind the fade, and comes back only from beyond it.
// While they wait they stand far outside the city, so everything that asks who is near (view, footpaths, robots) finds nobody.

/** How far the player drives from the grid until the sidewalks may fill again (m): about the first 20 s of a race. */
export const QUIET_M=500;
/** Nobody is drawn beyond this distance (view.js FAR_M, and a little more). */
export const UNSEEN_M=190;
/** The car is put somewhere else (the grid may be only 25 m away), not driven there, when it goes this far in one tick (m). */
const PUT_M=4,FAR_PUT_M=30;
/** Fans line the curb of the opening race. On the grid, nobody else is nearer than this (m): fans and walkers are one cast of
 *  14 bodies, so the same person stood there twice, and a walker went through a fan (Mac, 2026-12-25). */
export const FANS_M=60;
const AWAY=1e6,EVERY=15;

const near=(w,car)=>Math.abs(w.x-car.x)<UNSEEN_M&&Math.abs(w.z-car.z)<UNSEEN_M;

/** One tick, before the crowd's own. state.closed: a race has the street; state.fans: fans stand along it. */
export function raceQuiet(state,car){
  if(!state.busy)return;
  const q=state.quiet??={on:false,was:false,driven:0,out:[],x:car.x,z:car.z,first:true};
  const moved=Math.hypot(car.x-q.x,car.z-q.z),put=moved>PUT_M||q.first,farPut=moved>FAR_PUT_M||q.first;
  q.x=car.x;q.z=car.z;q.first=false;
  const starts=!!state.closed&&!q.was;q.was=!!state.closed;
  if(starts||state.closed&&farPut){q.on=true;q.driven=0;}
  else if(q.on&&!put)q.driven+=moved;
  if(!state.closed||q.driven>QUIET_M)q.on=false;
  if(!q.on&&!q.out.length)return;
  if(!starts&&!put&&state.tick%EVERY)return;
  let changed=false;
  // A pair leaves and comes back together: whoever leads speaks for both.
  const headOf=(w)=>w.leader>=0?state.people[w.leader]:w,placeOf=(w)=>w.away??w;
  if(q.on){
    for(const w of state.people){
      if(w.away)continue;
      const head=headOf(w),place=placeOf(head);
      const amongFans=state.fans&&put&&Math.hypot(place.x-car.x,place.z-car.z)<FANS_M;
      if(!w.busy&&!amongFans)continue;
      if(w.onFare||w.fall||w.dodge||head.fall||head.dodge||state.hail?.id===w.id)continue;
      if(put||!near(place,car)&&!near(w,car)){w.away={x:w.x,z:w.z};w.x+=AWAY;q.out.push(w);changed=true;}
    }
  }else{
    q.out=q.out.filter(w=>{
      if(near(w.away,car)||near(placeOf(headOf(w)),car))return true;
      w.x=w.away.x;w.z=w.away.z;w.away=null;changed=true;return false;
    });
  }
  if(changed)state.close=null;
}
