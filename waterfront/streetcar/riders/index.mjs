// Streetcar riders: a small pure wrapper for the game loop. No three.js, DOM, clock or network.
//
//   import {createStreetcarRiders} from './streetcar/riders/index.mjs';
//   const riders=createStreetcarRiders(streetcars,{ground:(x,z)=>meshGroundHeight(world,x,z),curbs});
//   every fixed tick, after streetcars.update(...):  riders.step(car,camera?{x,z,fx,fz}:null);
//   every frame:                                      for(const p of riders.people())if(p.visible) draw p
//   restart:                                          riders.reset();
//
// `curbs` is the route's drawn curbs ({segments}, after trimJunctionCurbs) for the exact strip top;
// without it the strip top is the ground plus 0.385 m (within 3 cm). See README.md.
import {createRiderModel,initialRiders,stepRiders,publishRiders,ridersDigest} from './riders.mjs';
import {stoneTop} from './platforms.mjs';

export * from './riders.mjs';
export {PLATFORMS,DOOR_TABLE,stoneTop} from './platforms.mjs';

export function createStreetcarRiders(streetcars,{ground,curbs=null,stripTop=null}={}){
  const model=createRiderModel(streetcars.alignment,{ground,stripTop:stripTop??(curbs?.segments?stoneTop(curbs.segments):null)});
  let state=initialRiders(model);
  return {
    model,
    get state(){return state;},
    /** One fixed tick. car: the cab's state {x,z,heading,speed}; viewer: the camera {x,z,fx,fz} (default: the cab). */
    step(car,viewer=null){
      const cab=car?{x:car.x,z:car.z,heading:car.heading,speed:car.speed??0}:null;
      state=stepRiders(model,state,{cars:streetcars.state.cars,cab,viewer:viewer??cab});
    },
    /** Plain people for the renderer (ids 810000 to 899999), hidden riders included with visible:false. */
    people(){return publishRiders(model,state,streetcars.state.cars);},
    reset(){state=initialRiders(model);},
    info(){
      const count={};for(const r of state.riders)count[r.state]=(count[r.state]??0)+1;
      return {tick:state.tick,riders:state.riders.length,states:count,digest:ridersDigest(state)};
    },
  };
}
