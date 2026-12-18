import {FootstepClock} from '../../src/audio/vehicle-sound.ts';

const HEARING_RADIUS=12,MAX_WALKERS=4;

// The distant crowd has a continuous ambient bed. Only the closest moving
// shoes contribute individual strikes, spatialized from the camera heading.
export function createFootsteps(){
  let nearby=[],nextSelection=0;
  const clocks=new Map();
  let count=0,last=null;
  function update(car,viewer,people,guests,seconds,dt,inCab,play){
    if(seconds>=nextSelection){
      nextSelection=seconds+.22;
      nearby=[];
      for(const list of [people,guests])for(const w of list){
        if(!w||w.onFare||w.visible===false||w.v<.3||w.dodge?.hop>0)continue;
        const d=Math.hypot(w.x-car.x,w.z-car.z);
        if(d<HEARING_RADIUS)nearby.push({w,d});
      }
      nearby.sort((a,b)=>a.d-b.d||a.w.id-b.w.id);nearby.length=Math.min(nearby.length,MAX_WALKERS);
      for(const id of clocks.keys())if(!nearby.some(p=>p.w.id===id))clocks.delete(id);
    }
    for(const {w} of nearby){
      let source=clocks.get(w.id);
      if(!source){source={clock:new FootstepClock(),start:seconds+((w.id*37)%41)/100};clocks.set(w.id,source);}
      if(seconds<source.start)continue;
      const step=source.clock.update({speed:w.v,grounded:!w.dodge?.hop,sprint:w.v>4.5},dt);
      if(!step)continue;
      const dx=w.x-car.x,dz=w.z-car.z,d=Math.hypot(dx,dz);
      const gain=step.gain*.39*Math.max(0,1-d/HEARING_RADIUS)**1.25/(1+.12*Math.abs(car.speed))*(inCab?.66:1);
      if(gain<.002)continue;
      const pan=Math.max(-1,Math.min(1,(dx*(-viewer.fz)+dz*viewer.fx)/Math.max(1,d)));
      const variant=1+(step.variant+w.id)%4;
      play('step-'+variant,gain,.94+.025*(w.id%6),inCab?1450:3200,pan);
      count++;last={id:w.id,variant,pan,gain,distance:d};
    }
  }
  return {update,info:()=>({count,last})};
}
